package api

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/siroc-dev/siroc/internal/auth"
	"github.com/siroc-dev/siroc/internal/backup"
	"github.com/siroc-dev/siroc/internal/dbmgmt"
	"github.com/siroc-dev/siroc/internal/rpc"
	"github.com/siroc-dev/siroc/internal/secret"
	"github.com/siroc-dev/siroc/internal/siteopts"
	"github.com/siroc-dev/siroc/internal/sqlpack"
	"github.com/siroc-dev/siroc/internal/store"
	"github.com/siroc-dev/siroc/internal/validate"
)

func (s *Server) fetchFile(w http.ResponseWriter, r *http.Request) {
	var body struct {
		User string `json:"user"`
		Path string `json:"path"`
		URL  string `json:"url"`
		Dest string `json:"dest"`
	}
	if !decode(w, r, &body) {
		return
	}
	username, root, ok := s.fileUser(w, r, body.User)
	if !ok {
		return
	}
	req := rpc.FileReq{Username: username, Path: body.Path, URL: body.URL, Dest: body.Dest, Root: root, Roots: s.fileRoots(username, root)}
	out, err := s.Agent.FileFetch(req)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) searchFiles(w http.ResponseWriter, r *http.Request) {
	var body struct {
		User  string `json:"user"`
		Path  string `json:"path"`
		Query string `json:"query"`
	}
	if !decode(w, r, &body) {
		return
	}
	username, root, ok := s.fileUser(w, r, body.User)
	if !ok {
		return
	}
	req := rpc.FileReq{Username: username, Path: body.Path, Query: body.Query, Root: root, Roots: s.fileRoots(username, root)}
	out, err := s.Agent.FileSearch(req)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) listBackupDests(w http.ResponseWriter, r *http.Request) {
	list, err := s.Store.ListBackupDests()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if !isAdmin(currentUser(r)) {
		owner := currentUser(r).Username
		filtered := list[:0]
		for _, d := range list {
			if d.Owner == owner {
				filtered = append(filtered, d)
			}
		}
		list = filtered
		if list == nil {
			list = []store.BackupDest{}
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) createBackupDest(w http.ResponseWriter, r *http.Request) {
	var body backupDestBody
	if !decode(w, r, &body) {
		return
	}
	d, err := s.fillBackupDest(body, nil)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	d, err = s.scopeBackupDest(r, d)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	out, err := s.Store.CreateBackupDest(d)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) updateBackupDest(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid id"))
		return
	}
	prev, ok := s.ownedBackupDest(w, r, id)
	if !ok {
		return
	}
	var body backupDestBody
	if !decode(w, r, &body) {
		return
	}
	d, err := s.fillBackupDest(body, prev)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	d.Owner = prev.Owner
	d, err = s.scopeBackupDest(r, d)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := s.Store.UpdateBackupDest(d); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	out, err := s.Store.GetBackupDest(id)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

type backupDestBody struct {
	Name      string `json:"name"`
	Kind      string `json:"kind"`
	Host      string `json:"host"`
	Port      int    `json:"port"`
	User      string `json:"user"`
	Password  string `json:"password"`
	Path      string `json:"path"`
	Bucket    string `json:"bucket"`
	Region    string `json:"region"`
	Endpoint  string `json:"endpoint"`
	Prefix    string `json:"prefix"`
	UseSSL    *bool  `json:"useSSL"`
	AccessKey string `json:"accessKey"`
	SecretKey string `json:"secretKey"`
}

func (s *Server) fillBackupDest(body backupDestBody, prev *store.BackupDest) (store.BackupDest, error) {
	kind := strings.ToLower(strings.TrimSpace(body.Kind))
	switch kind {
	case "local", "ftp", "s3":
	default:
		return store.BackupDest{}, fmt.Errorf("kind must be local, ftp, or s3")
	}
	name := strings.TrimSpace(body.Name)
	if name == "" {
		return store.BackupDest{}, fmt.Errorf("name required")
	}
	d := store.BackupDest{
		Name:     name,
		Kind:     kind,
		Host:     strings.TrimSpace(body.Host),
		Port:     body.Port,
		User:     strings.TrimSpace(body.User),
		Path:     strings.TrimSpace(body.Path),
		Bucket:   strings.TrimSpace(body.Bucket),
		Region:   strings.TrimSpace(body.Region),
		Endpoint: strings.TrimSpace(body.Endpoint),
		Prefix:   strings.TrimSpace(body.Prefix),
		UseSSL:   true,
	}
	if prev != nil {
		d.ID = prev.ID
		d.PasswordEnc = prev.PasswordEnc
		d.SecretEnc = prev.SecretEnc
	}
	if body.UseSSL != nil {
		d.UseSSL = *body.UseSSL
	} else if prev != nil {
		d.UseSSL = prev.UseSSL
	}
	if kind == "s3" {
		if strings.TrimSpace(body.AccessKey) != "" {
			d.User = strings.TrimSpace(body.AccessKey)
		} else if prev != nil {
			d.User = prev.User
		}
	}
	if body.Password != "" {
		enc, err := s.encryptPassword(body.Password)
		if err != nil {
			return store.BackupDest{}, err
		}
		d.PasswordEnc = enc
	}
	secretVal := body.SecretKey
	if secretVal == "" && kind == "s3" && body.Password != "" {
		secretVal = body.Password
	}
	if secretVal != "" {
		enc, err := s.encryptPassword(secretVal)
		if err != nil {
			return store.BackupDest{}, err
		}
		d.SecretEnc = enc
	}
	return d, nil
}

func (s *Server) backupDestOwner(r *http.Request, d *store.BackupDest) error {
	if isAdmin(currentUser(r)) {
		return nil
	}
	if d == nil || d.Owner != currentUser(r).Username {
		return fmt.Errorf("destination not found")
	}
	return nil
}

// ownedBackupDest loads a destination and enforces ownership. A missing
// destination and one owned by someone else return the same 404 so a
// non-admin cannot tell valid IDs of other accounts apart from unused ones.
func (s *Server) ownedBackupDest(w http.ResponseWriter, r *http.Request, id int64) (*store.BackupDest, bool) {
	dest, err := s.Store.GetBackupDest(id)
	if err == nil {
		err = s.backupDestOwner(r, dest)
	}
	if err != nil {
		writeErr(w, http.StatusNotFound, fmt.Errorf("destination not found"))
		return nil, false
	}
	return dest, true
}

func (s *Server) scopeBackupDest(r *http.Request, d store.BackupDest) (store.BackupDest, error) {
	if isAdmin(currentUser(r)) {
		return d, nil
	}
	d.Owner = currentUser(r).Username
	if d.Kind != "local" {
		return d, nil
	}
	dir, err := backup.UserLocalDir(d.Owner, d.Path)
	if err != nil {
		return d, err
	}
	d.Path = dir
	return d, nil
}

func (s *Server) sysopsStatus(w http.ResponseWriter, _ *http.Request) {
	out, err := s.Agent.Sysops(rpc.SysopsReq{Action: "status"})
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) sysopsApply(w http.ResponseWriter, r *http.Request) {
	var body rpc.SysopsReq
	if !decode(w, r, &body) {
		return
	}
	out, err := s.Agent.Sysops(body)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) sysopsDisk(w http.ResponseWriter, _ *http.Request) {
	out, err := s.Agent.Disk()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) setAccountQuota(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	username := chi.URLParam(r, "username")
	if err := validate.LinuxUser(username); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	var body struct {
		LimitMB int64 `json:"limitMB"`
	}
	if !decode(w, r, &body) {
		return
	}
	if body.LimitMB < 0 {
		body.LimitMB = 0
	}
	out, err := s.Agent.QuotaSet(username, body.LimitMB)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	_ = s.Store.UpdateAccountQuota(username, body.LimitMB)
	if out != nil {
		out.LimitMB = body.LimitMB
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) listAccountRedis(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	out, err := s.Agent.ListUserRedis()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if out == nil {
		out = []rpc.UserRedis{}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) getAccountRedis(w http.ResponseWriter, r *http.Request) {
	username := chi.URLParam(r, "username")
	if _, ok := s.accountOrErr(w, r, username); !ok {
		return
	}
	if err := validate.LinuxUser(username); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	out, err := s.Agent.UserRedis(username)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) setAccountRedis(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	username := chi.URLParam(r, "username")
	if _, ok := s.accountOrErr(w, r, username); !ok {
		return
	}
	if err := validate.LinuxUser(username); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	var body struct {
		Enabled        *bool `json:"enabled"`
		RotatePassword bool  `json:"rotatePassword"`
		MaxMemoryMB    int64 `json:"maxMemoryMB"`
	}
	if !decode(w, r, &body) {
		return
	}
	out, err := s.Agent.SetUserRedis(rpc.UserRedisReq{
		Username:       username,
		Enabled:        body.Enabled,
		RotatePassword: body.RotatePassword,
		MaxMemoryMB:    body.MaxMemoryMB,
	})
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) listQuota(w http.ResponseWriter, r *http.Request) {
	accs, err := s.Store.ListAccounts()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	u := currentUser(r)
	var out []rpc.QuotaInfo
	for _, a := range accs {
		if !isAdmin(u) && u.Username != a.Username {
			continue
		}
		info, err := s.Agent.QuotaGet(a.Username)
		if err != nil {
			info = &rpc.QuotaInfo{Username: a.Username, LimitMB: a.DiskQuotaMB, Message: err.Error()}
		} else {
			info.LimitMB = a.DiskQuotaMB
			if a.DiskQuotaMB > 0 {
				info.LimitBytes = a.DiskQuotaMB * 1024 * 1024
			}
		}
		out = append(out, *info)
	}
	if out == nil {
		out = []rpc.QuotaInfo{}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) pmaRoot(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	out, err := s.Agent.PMARoot()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) pmaAutologin(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid id"))
		return
	}
	db, err := s.Store.GetDatabase(id)
	if err != nil {
		writeErr(w, http.StatusNotFound, fmt.Errorf("database not found"))
		return
	}
	if !s.allowAccount(w, r, db.Username) {
		return
	}
	pass := ""
	if db.PasswordEnc != "" {
		pass, err = s.decryptPassword(db.PasswordEnc)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
	} else {
		pass, err = secret.RandomPassword(16)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err)
			return
		}
	}
	if err := s.Agent.DBPasswordDB(db.DBUser, pass, db.DBName, db.Username, dbmgmt.ExpandStored(db.AccessHosts)); err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("prepare phpMyAdmin login: %w", err))
		return
	}
	if db.PasswordEnc == "" {
		if enc, e := s.encryptPassword(pass); e == nil {
			_ = s.Store.UpdateDatabasePassword(db.ID, enc)
		}
	}
	out, err := s.Agent.PMASignon(rpc.PMASignonReq{DBUser: db.DBUser, Password: pass, Host: "127.0.0.1"})
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) exportDatabase(w http.ResponseWriter, r *http.Request) {
	db, ok := s.databaseForRequest(w, r)
	if !ok {
		return
	}
	res, err := s.Agent.DBExport(db.DBName, r.URL.Query().Get("format"))
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	defer res.Body.Close()
	for _, h := range []string{"Content-Type", "Content-Disposition", "Content-Length"} {
		if v := res.Header.Get(h); v != "" {
			w.Header().Set(h, v)
		}
	}
	if w.Header().Get("Content-Type") == "" {
		w.Header().Set("Content-Type", "application/octet-stream")
	}
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, res.Body)
}

func (s *Server) importDatabase(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, sqlpack.MaxUpload+8<<20)
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("upload too large or invalid (max 10GB)"))
		return
	}
	db, ok := s.databaseForRequest(w, r)
	if !ok {
		return
	}
	if db.PasswordEnc == "" {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("reset the database password before importing"))
		return
	}
	pass, err := s.decryptPassword(db.PasswordEnc)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	f, hdr, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	defer f.Close()
	name := filepath.Base(hdr.Filename)
	if err := s.Agent.DBImport(db.DBName, db.DBUser, pass, name, f); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) importDatabaseLog(w http.ResponseWriter, r *http.Request) {
	db, ok := s.databaseForRequest(w, r)
	if !ok {
		return
	}
	var offset int64
	fmt.Sscan(r.URL.Query().Get("offset"), &offset)
	out, err := s.Agent.DBImportLog(db.DBName, offset)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func rewritePMACookiePath(c string) string {
	parts := strings.Split(c, ";")
	found := false
	for i, p := range parts {
		trim := strings.TrimSpace(p)
		key, val, ok := strings.Cut(trim, "=")
		if !ok || !strings.EqualFold(strings.TrimSpace(key), "Path") {
			continue
		}
		found = true
		cur := strings.TrimSpace(val)
		if cur == "/" || cur == "" {
			parts[i] = " Path=/pma/"
		}
	}
	out := strings.Join(parts, ";")
	if !found {
		out += "; Path=/pma/"
	}
	return out
}

func (s *Server) pmaProxy() http.Handler {
	target, _ := url.Parse("http://127.0.0.1:9088")
	proxy := httputil.NewSingleHostReverseProxy(target)
	orig := proxy.Director
	proxy.Director = func(req *http.Request) {
		orig(req)
		req.URL.Path = strings.TrimPrefix(req.URL.Path, "/pma")
		if req.URL.Path == "" {
			req.URL.Path = "/"
		}
		req.Host = "pma.cp.local"
		req.Header.Set("X-Forwarded-Prefix", "/pma")
		if req.TLS != nil && req.Header.Get("X-Forwarded-Proto") == "" {
			req.Header.Set("X-Forwarded-Proto", "https")
		}
	}
	proxy.ModifyResponse = func(res *http.Response) error {
		if loc := res.Header.Get("Location"); loc != "" {
			if strings.HasPrefix(loc, "/") && !strings.HasPrefix(loc, "/pma") {
				res.Header.Set("Location", "/pma"+loc)
			}
		}
		if cookies := res.Header.Values("Set-Cookie"); len(cookies) > 0 {
			res.Header.Del("Set-Cookie")
			for _, c := range cookies {
				res.Header.Add("Set-Cookie", rewritePMACookiePath(c))
			}
		}
		return nil
	}
	var healMu sync.Mutex
	var healed time.Time
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, err error) {
		healMu.Lock()
		if s.Agent != nil && time.Since(healed) > 15*time.Second {
			_ = s.Agent.PMAEnsure()
			healed = time.Now()
		}
		healMu.Unlock()
		http.Error(w, "phpMyAdmin backend is down. Install PHP and phpMyAdmin from Software, then open it again from Databases. ("+err.Error()+")", http.StatusBadGateway)
	}
	return proxy
}

func (s *Server) listBackupJobs(w http.ResponseWriter, r *http.Request) {
	account := ""
	u := currentUser(r)
	if !isAdmin(u) {
		account = u.Username
	} else if q := r.URL.Query().Get("account"); q != "" {
		account = q
	}
	list, err := s.Store.ListBackupJobs(account, 80)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) deleteBackupDest(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid id"))
		return
	}
	if _, ok := s.ownedBackupDest(w, r, id); !ok {
		return
	}
	n, err := s.Store.CountBackupCronsByDest(id)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if n > 0 {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("a backup schedule still uses this destination"))
		return
	}
	if err := s.Store.DeleteBackupDest(id); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) runBackup(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Username  string `json:"username"`
		DestID    int64  `json:"destId"`
		IncludeDB *bool  `json:"includeDB"`
		Layout    string `json:"layout"`
	}
	if !decode(w, r, &body) {
		return
	}
	includeDB := true
	if body.IncludeDB != nil {
		includeDB = *body.IncludeDB
	}
	layout, err := backup.NormalizeLayout(body.Layout)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	dest, ok := s.ownedBackupDest(w, r, body.DestID)
	if !ok {
		return
	}
	if !isAdmin(currentUser(r)) && dest.Kind == "local" {
		if _, err := backup.UserLocalDir(currentUser(r).Username, dest.Path); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
	}
	names, ok := s.backupUsernames(w, r, body.Username)
	if !ok {
		return
	}
	var jobs []*store.BackupJob
	for _, name := range names {
		job, err := s.Store.CreateBackupJob(name, dest.ID, dest.Name)
		if err != nil {
			for _, created := range jobs {
				_, _ = s.Store.FinishBackupJobIfRunning(created.ID, "error", "could not start backup", "", "", 0)
			}
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		jobs = append(jobs, job)
	}
	saved := *dest
	go s.runBackupJobs(jobs, &saved, includeDB, layout)
	writeJSON(w, http.StatusOK, map[string]any{"jobs": jobs})
}

func (s *Server) runBackupJobs(jobs []*store.BackupJob, dest *store.BackupDest, includeDB bool, layout string) {
	for _, job := range jobs {
		_ = s.runOneBackup(job, dest, includeDB, 0, layout)
	}
}

func (s *Server) executeBackup(names []string, dest *store.BackupDest, includeDB bool, retain int, layout string) ([]*store.BackupJob, error) {
	var jobs []*store.BackupJob
	var firstErr error
	okN := 0
	for _, name := range names {
		acc, err := s.Store.GetAccountByName(name)
		if err != nil {
			continue
		}
		job, err := s.Store.CreateBackupJob(acc.Username, dest.ID, dest.Name)
		if err != nil {
			firstErr = err
			continue
		}
		if err := s.runOneBackup(job, dest, includeDB, retain, layout); err != nil {
			if firstErr == nil {
				firstErr = err
			}
			job, _ = s.Store.GetBackupJob(job.ID)
			jobs = append(jobs, job)
			continue
		}
		okN++
		job, _ = s.Store.GetBackupJob(job.ID)
		jobs = append(jobs, job)
	}
	if okN == 0 && firstErr != nil {
		return jobs, firstErr
	}
	return jobs, nil
}

func (s *Server) runOneBackup(job *store.BackupJob, dest *store.BackupDest, includeDB bool, retain int, layout string) error {
	if job == nil {
		return fmt.Errorf("backup job missing")
	}
	cur, err := s.Store.GetBackupJob(job.ID)
	if err != nil {
		return err
	}
	if cur.Status != "running" {
		return nil
	}
	acc, err := s.Store.GetAccountByName(job.Account)
	if err != nil {
		_, _ = s.Store.FinishBackupJobIfRunning(job.ID, "error", "account not found", "", "", 0)
		return err
	}
	req := s.backupDestReq(dest)
	req.Username = acc.Username
	req.IncludeDB = includeDB
	req.Retain = retain
	req.Layout = layout
	req.RunID = strconv.FormatInt(job.ID, 10)
	req.Manifest = s.userBackupManifest(acc)
	if req.Manifest != nil {
		for _, d := range req.Manifest.Databases {
			req.Databases = append(req.Databases, d.DBName)
		}
	}
	out, err := s.Agent.BackupRun(req)
	if err != nil {
		status, msg := "error", err.Error()
		if backupCancelled(err) {
			status, msg = "cancelled", "Cancelled"
		}
		_, _ = s.Store.FinishBackupJobIfRunning(job.ID, status, msg, "", "", 0)
		return err
	}
	_, _ = s.Store.FinishBackupJobIfRunning(job.ID, "ok", out.Message, out.Path, out.Remote, out.Size)
	return nil
}

func backupCancelled(err error) bool {
	return err != nil && strings.Contains(strings.ToLower(err.Error()), "backup cancelled")
}

func (s *Server) cancelBackupJob(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid id"))
		return
	}
	job, err := s.Store.GetBackupJob(id)
	if err != nil {
		writeErr(w, http.StatusNotFound, fmt.Errorf("backup not found"))
		return
	}
	if !s.allowAccount(w, r, job.Account) {
		return
	}
	if job.Status == "cancelled" {
		writeJSON(w, http.StatusOK, job)
		return
	}
	if job.Status != "running" {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("backup is not running"))
		return
	}
	if err := s.Store.CancelBackupJob(id); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if s.Agent != nil {
		_ = s.Agent.BackupCancel(strconv.FormatInt(id, 10))
	}
	job, _ = s.Store.GetBackupJob(id)
	writeJSON(w, http.StatusOK, job)
}

func (s *Server) listBackupCrons(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	list, err := s.Store.ListBackupCrons()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) createBackupCron(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	var body backupCronBody
	if !decode(w, r, &body) {
		return
	}
	row, err := s.buildBackupCron(body, nil)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	row.Enabled = true
	created, err := s.Store.CreateBackupCron(row)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := s.SyncBackupCron(); err != nil {
		_ = s.Store.DeleteBackupCron(created.ID)
		writeErr(w, http.StatusBadRequest, fmt.Errorf("saved schedule could not be installed in cron: %w", err))
		return
	}
	writeJSON(w, http.StatusOK, created)
}

func (s *Server) setBackupCron(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid id"))
		return
	}
	var body backupCronBody
	if !decode(w, r, &body) {
		return
	}
	prev, err := s.Store.GetBackupCron(id)
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("schedule not found"))
		return
	}
	if !backupCronEdit(body) {
		if body.Enabled == nil {
			writeErr(w, http.StatusBadRequest, fmt.Errorf("enabled is required"))
			return
		}
		if err := s.Store.SetBackupCronEnabled(id, *body.Enabled); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if err := s.SyncBackupCron(); err != nil {
			_ = s.Store.SetBackupCronEnabled(id, prev.Enabled)
			writeErr(w, http.StatusBadRequest, fmt.Errorf("schedule could not be updated in cron: %w", err))
			return
		}
		updated, err := s.Store.GetBackupCron(id)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		writeJSON(w, http.StatusOK, updated)
		return
	}
	row, err := s.buildBackupCron(body, prev)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	row.ID = id
	if err := s.Store.UpdateBackupCron(row); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := s.SyncBackupCron(); err != nil {
		_ = s.Store.UpdateBackupCron(*prev)
		writeErr(w, http.StatusBadRequest, fmt.Errorf("schedule could not be updated in cron: %w", err))
		return
	}
	updated, err := s.Store.GetBackupCron(id)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

type backupCronBody struct {
	Name      string `json:"name"`
	Username  string `json:"username"`
	DestID    int64  `json:"destId"`
	IncludeDB *bool  `json:"includeDB"`
	Cycle     string `json:"cycle"`
	Minute    int    `json:"minute"`
	Hour      int    `json:"hour"`
	Weekday   int    `json:"weekday"`
	Monthday  int    `json:"monthday"`
	Retain    int    `json:"retain"`
	Layout    string `json:"layout"`
	Enabled   *bool  `json:"enabled"`
}

func backupCronEdit(body backupCronBody) bool {
	return body.DestID != 0 || strings.TrimSpace(body.Name) != "" || strings.TrimSpace(body.Username) != "" || strings.TrimSpace(body.Cycle) != ""
}

func (s *Server) buildBackupCron(body backupCronBody, prev *store.BackupCron) (store.BackupCron, error) {
	account := strings.TrimSpace(body.Username)
	if account == "" && prev != nil {
		account = prev.Account
	}
	if account == "" {
		account = "*"
	}
	if account != "*" {
		if err := validate.LinuxUser(account); err != nil {
			return store.BackupCron{}, err
		}
		if _, err := s.Store.GetAccountByName(account); err != nil {
			return store.BackupCron{}, fmt.Errorf("account not found")
		}
	}
	destID := body.DestID
	if destID == 0 && prev != nil {
		destID = prev.DestID
	}
	if _, err := s.Store.GetBackupDest(destID); err != nil {
		return store.BackupCron{}, fmt.Errorf("destination not found")
	}
	cycle := strings.ToLower(strings.TrimSpace(body.Cycle))
	if cycle == "" && prev != nil {
		cycle = prev.Cycle
	}
	if cycle == "" {
		cycle = "daily"
	}
	retain := body.Retain
	if retain == 0 && prev != nil {
		retain = prev.Retain
	}
	if retain == 0 {
		retain = 3
	}
	if retain < 1 || retain > 30 {
		return store.BackupCron{}, fmt.Errorf("retain must be 1-30")
	}
	layout, err := backup.NormalizeLayout(body.Layout)
	if err != nil {
		return store.BackupCron{}, err
	}
	minute, hour, weekday := body.Minute, body.Hour, body.Weekday
	monthday := body.Monthday
	if prev != nil {
		// The form only sends the fields for the selected cycle.
		switch cycle {
		case "hourly":
			hour, weekday, monthday = prev.Hour, prev.Weekday, prev.Monthday
		case "daily":
			weekday, monthday = prev.Weekday, prev.Monthday
		case "weekly":
			monthday = prev.Monthday
		case "monthly":
			weekday = prev.Weekday
		}
	}
	if monthday == 0 {
		monthday = 1
	}
	task := backup.CronTask{ID: 1, Cycle: cycle, Minute: minute, Hour: hour, Weekday: weekday, Monthday: monthday, Enabled: true}
	if _, err := backup.RenderCronFile("/usr/local/bin/siroc-panel", []backup.CronTask{task}); err != nil {
		return store.BackupCron{}, err
	}
	name := strings.TrimSpace(body.Name)
	if name == "" && prev != nil {
		name = prev.Name
	}
	if name == "" {
		if account == "*" {
			name = "Backup all accounts"
		} else {
			name = "Backup " + account
		}
	}
	if len(name) > 80 || strings.ContainsAny(name, "\r\n") {
		return store.BackupCron{}, fmt.Errorf("task name is invalid")
	}
	includeDB := true
	if prev != nil {
		includeDB = prev.IncludeDB
	}
	if body.IncludeDB != nil {
		includeDB = *body.IncludeDB
	}
	enabled := true
	if prev != nil {
		enabled = prev.Enabled
	}
	if body.Enabled != nil {
		enabled = *body.Enabled
	}
	return store.BackupCron{
		Name: name, Account: account, DestID: destID, IncludeDB: includeDB,
		Cycle: cycle, Minute: minute, Hour: hour, Weekday: weekday, Monthday: monthday,
		Retain: retain, Layout: layout, Enabled: enabled,
	}, nil
}

const serverArchivesPath = "/var/backups/siroc"

func pickLocalDest(list []store.BackupDest) *store.BackupDest {
	var fallback *store.BackupDest
	for i := range list {
		d := &list[i]
		if d.Kind != "local" || strings.TrimSpace(d.Path) == "" {
			continue
		}
		clean := path.Clean(strings.ReplaceAll(d.Path, "\\", "/"))
		if clean == serverArchivesPath {
			return d
		}
		if fallback == nil {
			fallback = d
		}
	}
	return fallback
}

func (s *Server) ensureLocalDest() (*store.BackupDest, error) {
	list, err := s.Store.ListBackupDests()
	if err != nil {
		return nil, err
	}
	if d := pickLocalDest(list); d != nil {
		return d, nil
	}
	return s.Store.CreateBackupDest(store.BackupDest{
		Name: "Server archives",
		Kind: "local",
		Path: serverArchivesPath,
	})
}

func accountCrons(list []store.BackupCron) []backup.AccountCron {
	out := make([]backup.AccountCron, 0, len(list))
	for _, c := range list {
		out = append(out, backup.AccountCron{
			Account: c.Account, Enabled: c.Enabled, Cycle: c.Cycle,
			Minute: c.Minute, Hour: c.Hour, Weekday: c.Weekday, Monthday: c.Monthday,
		})
	}
	return out
}

func (s *Server) setAccountBackup(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	username := strings.TrimSpace(chi.URLParam(r, "username"))
	if err := validate.LinuxUser(username); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if _, err := s.Store.GetAccountByName(username); err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("account not found"))
		return
	}
	var body struct {
		Enabled *bool `json:"enabled"`
	}
	if !decode(w, r, &body) {
		return
	}
	if body.Enabled == nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("enabled is required"))
		return
	}
	list, err := s.Store.ListBackupCrons()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	var mine []store.BackupCron
	allOn := false
	for _, c := range list {
		if c.Account == username {
			mine = append(mine, c)
		}
		if c.Account == "*" && c.Enabled {
			allOn = true
		}
	}
	if *body.Enabled {
		if len(mine) == 0 && !allOn {
			dest, err := s.ensureLocalDest()
			if err != nil {
				writeErr(w, http.StatusBadRequest, err)
				return
			}
			include := true
			row, err := s.buildBackupCron(backupCronBody{
				Username:  username,
				DestID:    dest.ID,
				IncludeDB: &include,
				Cycle:     "daily",
				Minute:    30,
				Hour:      1,
				Retain:    3,
			}, nil)
			if err != nil {
				writeErr(w, http.StatusBadRequest, err)
				return
			}
			row.Enabled = true
			created, err := s.Store.CreateBackupCron(row)
			if err != nil {
				writeErr(w, http.StatusBadRequest, err)
				return
			}
			if err := s.SyncBackupCron(); err != nil {
				_ = s.Store.DeleteBackupCron(created.ID)
				writeErr(w, http.StatusBadRequest, fmt.Errorf("saved schedule could not be installed in cron: %w", err))
				return
			}
		} else {
			var changed []int64
			for _, c := range mine {
				if c.Enabled {
					continue
				}
				if err := s.Store.SetBackupCronEnabled(c.ID, true); err != nil {
					for _, id := range changed {
						_ = s.Store.SetBackupCronEnabled(id, false)
					}
					writeErr(w, http.StatusBadRequest, err)
					return
				}
				changed = append(changed, c.ID)
			}
			if len(changed) > 0 {
				if err := s.SyncBackupCron(); err != nil {
					for _, id := range changed {
						_ = s.Store.SetBackupCronEnabled(id, false)
					}
					writeErr(w, http.StatusBadRequest, fmt.Errorf("schedule could not be updated in cron: %w", err))
					return
				}
			}
		}
	} else {
		var changed []int64
		for _, c := range mine {
			if !c.Enabled {
				continue
			}
			if err := s.Store.SetBackupCronEnabled(c.ID, false); err != nil {
				for _, id := range changed {
					_ = s.Store.SetBackupCronEnabled(id, true)
				}
				writeErr(w, http.StatusBadRequest, err)
				return
			}
			changed = append(changed, c.ID)
		}
		if len(changed) > 0 {
			if err := s.SyncBackupCron(); err != nil {
				for _, id := range changed {
					_ = s.Store.SetBackupCronEnabled(id, true)
				}
				writeErr(w, http.StatusBadRequest, fmt.Errorf("schedule could not be updated in cron: %w", err))
				return
			}
		}
	}
	list, err = s.Store.ListBackupCrons()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	enabled, locked, summary := backup.AccountAuto(username, accountCrons(list))
	writeJSON(w, http.StatusOK, map[string]any{"enabled": enabled, "locked": locked, "summary": summary})
}

func (s *Server) deleteBackupCron(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid id"))
		return
	}
	if err := s.Store.DeleteBackupCron(id); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := s.SyncBackupCron(); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) SyncBackupCron() error {
	list, err := s.Store.ListBackupCrons()
	if err != nil {
		return err
	}
	bin, err := os.Executable()
	if err != nil {
		return err
	}
	tasks := make([]backup.CronTask, 0, len(list))
	for _, c := range list {
		tasks = append(tasks, backup.CronTask{
			ID: c.ID, Cycle: c.Cycle, Minute: c.Minute, Hour: c.Hour,
			Weekday: c.Weekday, Monthday: c.Monthday, Enabled: c.Enabled,
		})
	}
	body, err := backup.RenderCronFile(bin, tasks)
	if err != nil {
		return err
	}
	return s.Agent.BackupCronInstall(body)
}

func (s *Server) RunScheduledBackup(id int64) error {
	c, err := s.Store.GetBackupCron(id)
	if err != nil {
		return err
	}
	if !c.Enabled {
		return nil
	}
	dest, err := s.Store.GetBackupDest(c.DestID)
	if err != nil {
		_ = s.Store.TouchBackupCron(id, "error", "destination not found")
		return fmt.Errorf("destination not found")
	}
	var names []string
	if c.Account == "" || c.Account == "*" {
		list, err := s.Store.ListAccounts()
		if err != nil {
			return err
		}
		for _, a := range list {
			names = append(names, a.Username)
		}
	} else {
		names = []string{c.Account}
	}
	if len(names) == 0 {
		_ = s.Store.TouchBackupCron(id, "error", "no hosting accounts")
		return fmt.Errorf("no hosting accounts to back up")
	}
	jobs, err := s.executeBackup(names, dest, c.IncludeDB, c.Retain, c.Layout)
	status, msg := "ok", ""
	if err != nil {
		status = "error"
		if backupCancelled(err) {
			status = "cancelled"
		}
		msg = err.Error()
	} else {
		for _, j := range jobs {
			if j != nil && (j.Status == "error" || j.Status == "cancelled") {
				status = "error"
				msg = j.Message
				break
			}
		}
	}
	_ = s.Store.TouchBackupCron(id, status, msg)
	if status == "error" {
		if err != nil {
			return err
		}
		return fmt.Errorf("%s", msg)
	}
	return nil
}

func (s *Server) backupUsernames(w http.ResponseWriter, r *http.Request, raw string) ([]string, bool) {
	name := strings.TrimSpace(raw)
	if name == "" || name == "*" {
		if !isAdmin(currentUser(r)) {
			writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
			return nil, false
		}
		list, err := s.Store.ListAccounts()
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return nil, false
		}
		var out []string
		for _, a := range list {
			out = append(out, a.Username)
		}
		if len(out) == 0 {
			writeErr(w, http.StatusBadRequest, fmt.Errorf("no hosting accounts to back up"))
			return nil, false
		}
		return out, true
	}
	if _, ok := s.accountOrErr(w, r, name); !ok {
		return nil, false
	}
	return []string{name}, true
}

func (s *Server) backupDestReq(dest *store.BackupDest) rpc.BackupReq {
	req := rpc.BackupReq{
		Kind:     dest.Kind,
		LocalDir: dest.Path,
		Host:     dest.Host,
		Port:     dest.Port,
		User:     dest.User,
		Path:     dest.Path,
		Endpoint: dest.Endpoint,
		Region:   dest.Region,
		Bucket:   dest.Bucket,
		Prefix:   dest.Prefix,
		UseSSL:   dest.UseSSL,
	}
	if dest.PasswordEnc != "" {
		req.Password, _ = s.decryptPassword(dest.PasswordEnc)
	}
	if dest.SecretEnc != "" {
		req.SecretKey, _ = s.decryptPassword(dest.SecretEnc)
	}
	req.AccessKey = dest.User
	return req
}

func (s *Server) inspectBackup(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	path := strings.TrimSpace(r.URL.Query().Get("path"))
	out, err := s.Agent.BackupRun(rpc.BackupReq{Restore: path, Inspect: true})
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) restoreBackup(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	var body struct {
		Username string `json:"username"`
		Path     string `json:"path"`
	}
	if !decode(w, r, &body) {
		return
	}
	out, err := s.Agent.BackupRun(rpc.BackupReq{Username: strings.TrimSpace(body.Username), Restore: body.Path})
	s.finishRestore(w, out, err)
}

func (s *Server) uploadRestore(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, backup.MaxRestoreUpload+8<<20)
	mr, err := r.MultipartReader()
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("upload a .tar.gz or .tar.zst archive"))
		return
	}
	var (
		filename string
		file     io.Reader
	)
	for {
		part, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			if strings.Contains(err.Error(), "request body too large") {
				writeErr(w, http.StatusBadRequest, fmt.Errorf("upload too large (max 10GB)"))
				return
			}
			writeErr(w, http.StatusBadRequest, fmt.Errorf("upload a .tar.gz or .tar.zst archive"))
			return
		}
		if part.FormName() != "file" {
			continue
		}
		filename = part.FileName()
		file = part
		break
	}
	if file == nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("file is required"))
		return
	}
	if _, err := backup.RestoreArchiveName(filename); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	out, err := s.Agent.BackupUpload(filename, file)
	if err != nil && strings.Contains(err.Error(), "request body too large") {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("upload too large (max 10GB)"))
		return
	}
	s.finishRestore(w, out, err)
}

func (s *Server) finishRestore(w http.ResponseWriter, out *rpc.BackupResp, err error) {
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if out != nil {
		mans := out.Manifests
		if len(mans) == 0 && out.Manifest != nil {
			mans = []*rpc.BackupManifest{out.Manifest}
		}
		for _, man := range mans {
			if err := s.applyBackupManifest(man); err != nil {
				writeErr(w, http.StatusBadRequest, fmt.Errorf("files restored, but panel records failed: %w", err))
				return
			}
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) installWordPress(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid id"))
		return
	}
	st, err := s.Store.GetSite(id)
	if err != nil {
		writeErr(w, http.StatusNotFound, fmt.Errorf("site not found"))
		return
	}
	if !s.allowAccount(w, r, st.Username) {
		return
	}
	var body struct {
		Title      string `json:"title"`
		URL        string `json:"url"`
		AdminUser  string `json:"adminUser"`
		AdminPass  string `json:"adminPass"`
		AdminEmail string `json:"adminEmail"`
		DBSuffix   string `json:"dbSuffix"`
		Prefix     string `json:"prefix"`
	}
	if !decode(w, r, &body) {
		return
	}
	if len(strings.TrimSpace(body.AdminPass)) < 8 {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("admin password must be at least 8 characters"))
		return
	}
	acc, ok := s.accountOrErr(w, r, st.Username)
	if !ok {
		return
	}
	engine, err := s.Agent.DBEngine()
	if err != nil || engine == "" {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("install MySQL or MariaDB first"))
		return
	}
	suf := strings.TrimSpace(body.DBSuffix)
	if suf == "" {
		generated, err := secret.RandomIdent(6)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err)
			return
		}
		suf = generated
	}
	if err := validate.DBIdent(suf); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	dbPass, err := secret.RandomPassword(16)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	dbName := acc.Username + "_" + suf
	dbUser := acc.Username + "_" + suf
	if err := s.Agent.DBCreate(rpc.DBCreateReq{DBName: dbName, DBUser: dbUser, Password: dbPass, Engine: engine, Account: acc.Username}); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	enc, _ := s.encryptPassword(dbPass)
	if _, err := s.Store.CreateDatabase(acc.ID, dbName, dbUser, engine, enc); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	siteURL := strings.TrimSpace(body.URL)
	if siteURL == "" {
		siteURL = "http://" + st.Domain
	}
	out, err := s.Agent.SiteApp(rpc.SiteAppReq{
		Username:   st.Username,
		Domain:     st.Domain,
		DocRoot:    st.DocRoot,
		PHPVersion: st.PHPVersion,
		Action:     "install-wordpress",
		Name:       body.Title,
		URL:        siteURL,
		AdminUser:  body.AdminUser,
		AdminPass:  body.AdminPass,
		AdminEmail: body.AdminEmail,
		DBName:     dbName,
		DBUser:     dbUser,
		DBPass:     dbPass,
		Prefix:     strings.TrimSpace(body.Prefix),
	})
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) userBackupManifest(acc *store.Account) *rpc.BackupManifest {
	man := &rpc.BackupManifest{
		Version:  1,
		Username: acc.Username,
		Created:  time.Now().UTC().Format(time.RFC3339),
		Account: rpc.BackupAccount{
			Username:    acc.Username,
			SSH:         acc.SSHEnabled,
			FTP:         acc.FTPEnabled,
			PHPCLI:      acc.PHPCLI,
			PythonCLI:   acc.PythonCLI,
			NodeCLI:     acc.NodeCLI,
			DiskQuotaMB: acc.DiskQuotaMB,
			WAFEnabled:  acc.WAFEnabled,
			PHPFpmJSON:  acc.PHPFpmJSON,
		},
	}
	if acc.PasswordEnc != "" {
		if pw, err := s.decryptPassword(acc.PasswordEnc); err == nil {
			man.Account.Password = pw
		}
	}
	sites, _ := s.Store.ListSites()
	for _, st := range sites {
		if st.Username != acc.Username {
			continue
		}
		row := rpc.BackupSite{
			Domain:     st.Domain,
			DocRoot:    st.DocRoot,
			PHPVersion: st.PHPVersion,
			Enabled:    st.Enabled,
			Aliases:    st.Aliases,
			SSL:        st.SSL,
			SSLKind:    st.SSLKind,
			Rewrite:    st.Rewrite,
			Kind:       st.Kind,
			ProxyPass:  st.ProxyPass,
			AppPort:    st.AppPort,
			AppCmd:     st.AppCmd,
			WAF:        st.WAFEnabled,
			WAFRemove:  append([]int(nil), st.WAFDisabledIDs...),
			WAFPaths:   append([]string(nil), st.WAFPaths...),
		}
		if !siteopts.IsZero(st.Options) {
			opt := st.Options
			row.Options = &opt
		}
		if g, err := s.Store.GetSiteGit(st.ID); err == nil && g != nil {
			row.GitRepo = g.Repo
			row.GitBranch = g.Branch
			row.GitPath = g.Path
			row.GitCommand = g.Command
			row.GitToken = g.Token
		}
		man.Sites = append(man.Sites, row)
	}
	dbs, _ := s.Store.ListDatabases()
	for _, d := range dbs {
		if d.Username != acc.Username {
			continue
		}
		row := rpc.BackupDatabase{DBName: d.DBName, DBUser: d.DBUser, Engine: d.Engine}
		if d.PasswordEnc != "" {
			if pw, err := s.decryptPassword(d.PasswordEnc); err == nil {
				row.Password = pw
			}
		}
		man.Databases = append(man.Databases, row)
	}
	ftps, _ := s.Store.ListFTPUsers(acc.ID)
	for _, f := range ftps {
		row := rpc.BackupFTP{Login: f.Login, Home: f.Home}
		if f.PasswordEnc != "" {
			if pw, err := s.decryptPassword(f.PasswordEnc); err == nil {
				row.Password = pw
			}
		}
		man.FTP = append(man.FTP, row)
	}
	return man
}

func (s *Server) applyBackupManifest(man *rpc.BackupManifest) error {
	if man == nil {
		return nil
	}
	username := strings.TrimSpace(man.Username)
	if username == "" {
		username = strings.TrimSpace(man.Account.Username)
	}
	if err := validate.LinuxUser(username); err != nil {
		return err
	}
	pass := strings.TrimSpace(man.Account.Password)
	_, accErr := s.Store.GetAccountByName(username)
	existedAcc := accErr == nil
	rotatePass := pass != "" || !(man.Account.KeepPassword && existedAcc)
	if pass == "" && rotatePass {
		pw, err := secret.RandomPassword(16)
		if err != nil {
			return err
		}
		pass = pw
		man.Account.Password = pass
	}
	ensurePass := ""
	if rotatePass {
		ensurePass = pass
	}
	u, err := s.Agent.UserEnsure(rpc.UserEnsureReq{Username: username, Password: ensurePass})
	if err != nil {
		return err
	}
	if !man.Account.SkipFlags || !existedAcc {
		_ = s.Agent.UserAccess(username, man.Account.SSH, man.Account.FTP)
	}
	acc, err := s.Store.GetAccountByName(username)
	if err != nil {
		enc, err := s.encryptPassword(pass)
		if err != nil {
			return err
		}
		acc, err = s.Store.CreateAccount(username, u.UID, u.GID, enc, man.Account.SSH, man.Account.FTP)
		if err != nil {
			return err
		}
		rotatePass = true
	}
	if rotatePass {
		enc, err := s.encryptPassword(pass)
		if err != nil {
			return err
		}
		hash, err := auth.Hash(pass)
		if err != nil {
			return err
		}
		if err := s.Store.UpsertHostPanelUser(username, hash); err != nil {
			return err
		}
		_ = s.Store.UpdateAccountPassword(username, enc)
	}
	if !man.Account.SkipFlags || !existedAcc {
		if !existedAcc || !man.Account.SkipFlags {
			_ = s.Store.UpdateAccountAccess(username, man.Account.SSH, man.Account.FTP)
		}
		if man.Account.PHPCLI != "" || man.Account.PythonCLI != "" || man.Account.NodeCLI != "" {
			_ = s.Store.UpdateAccountCLI(username, man.Account.PHPCLI, man.Account.PythonCLI, man.Account.NodeCLI)
		}
		if man.Account.DiskQuotaMB > 0 {
			_ = s.Store.UpdateAccountQuota(username, man.Account.DiskQuotaMB)
		}
		if !man.Account.SkipFlags {
			_ = s.Store.UpdateAccountWAF(username, man.Account.WAFEnabled)
		}
		if man.Account.PHPFpmJSON != "" {
			_ = s.Store.UpdateAccountPHP(username, man.Account.PHPFpmJSON)
		}
	} else if man.Account.FTP || len(man.FTP) > 0 {
		ssh := false
		if cur, err := s.Store.GetAccountByName(username); err == nil {
			ssh = cur.SSHEnabled
		}
		_ = s.Agent.UserAccess(username, ssh, true)
		_ = s.Store.UpdateAccountAccess(username, ssh, true)
	}
	for _, d := range man.Databases {
		if _, err := s.Store.GetDatabaseByName(d.DBName); err == nil {
			continue
		}
		dbEnc := ""
		if d.Password != "" {
			dbEnc, _ = s.encryptPassword(d.Password)
		}
		_, _ = s.Store.CreateDatabase(acc.ID, d.DBName, d.DBUser, d.Engine, dbEnc)
	}
	for _, st := range man.Sites {
		if existing, err := s.Store.GetSiteByDomain(st.Domain); err == nil {
			if existing.Username != username {
				continue
			}
			_ = s.writeRestoredSite(acc, st)
			_ = s.restoreSiteOptions(existing.ID, st.Options)
			if st.WAFRemove != nil {
				_ = s.Store.UpdateSiteWAFRules(existing.ID, st.WAFRemove)
			}
			if st.WAFPaths != nil {
				_ = s.Store.UpdateSiteWAFPaths(existing.ID, st.WAFPaths)
			}
			if st.GitRepo != "" {
				_ = s.Store.UpsertSiteGit(&store.SiteGit{
					SiteID: existing.ID, Repo: st.GitRepo, Branch: st.GitBranch, Path: st.GitPath, Command: st.GitCommand, Token: st.GitToken,
				})
			}
			continue
		}
		created, err := s.Store.CreateSite(acc.ID, st.Domain, st.DocRoot, st.PHPVersion, st.Aliases, st.Kind, st.ProxyPass, st.Rewrite, st.AppPort, st.AppCmd)
		if err != nil {
			return err
		}
		if err := s.writeRestoredSite(acc, st); err != nil {
			return err
		}
		if err := s.restoreSiteOptions(created.ID, st.Options); err != nil {
			return err
		}
		if st.WAFRemove != nil {
			_ = s.Store.UpdateSiteWAFRules(created.ID, st.WAFRemove)
		}
		if st.WAFPaths != nil {
			_ = s.Store.UpdateSiteWAFPaths(created.ID, st.WAFPaths)
		}
		if st.GitRepo != "" {
			token := st.GitToken
			if token == "" {
				token, _ = secret.RandomIdent(16)
			}
			_ = s.Store.UpsertSiteGit(&store.SiteGit{
				SiteID: created.ID, Repo: st.GitRepo, Branch: st.GitBranch, Path: st.GitPath, Command: st.GitCommand, Token: token,
			})
		}
	}
	for _, f := range man.FTP {
		if _, err := s.Store.GetFTPUserByLogin(f.Login); err == nil {
			continue
		}
		if f.Password == "" {
			continue
		}
		if _, err := s.Agent.FTPCreate(rpc.FTPCreateReq{Owner: username, Name: ftpNameFromLogin(username, f.Login), Password: f.Password, Home: ftpHomeRel(username, f.Home)}); err != nil {
			continue
		}
		ftpEnc, _ := s.encryptPassword(f.Password)
		_, _ = s.Store.CreateFTPUser(acc.ID, f.Login, f.Home, ftpEnc)
	}
	return nil
}

func (s *Server) writeRestoredSite(acc *store.Account, st rpc.BackupSite) error {
	php := st.PHPVersion
	if php == "" {
		php = "8.3"
	}
	kind := st.Kind
	if kind == "" {
		kind = "php"
	}
	var opt siteopts.Options
	if st.Options != nil {
		norm, err := siteopts.Normalize(*st.Options)
		if err != nil {
			return err
		}
		opt = norm
	}
	return s.Agent.SiteWrite(rpc.SiteWriteReq{
		Username:   acc.Username,
		Domain:     st.Domain,
		DocRoot:    st.DocRoot,
		PHPVersion: php,
		Enabled:    st.Enabled,
		Aliases:    st.Aliases,
		SSL:        st.SSL,
		SSLKind:    st.SSLKind,
		Rewrite:    st.Rewrite,
		Kind:       kind,
		ProxyPass:  st.ProxyPass,
		AppPort:    st.AppPort,
		AppCmd:     st.AppCmd,
		WAF:        st.WAF,
		WAFRemove:  append([]int(nil), st.WAFRemove...),
		WAFPaths:   append([]string(nil), st.WAFPaths...),
		Options:    opt,
		FPM:        s.accountFPMPtr(acc),
	})
}

func (s *Server) restoreSiteOptions(id int64, opt *siteopts.Options) error {
	if opt == nil {
		return nil
	}
	raw, err := siteopts.Marshal(*opt)
	if err != nil {
		return err
	}
	return s.Store.UpdateSiteOptions(id, raw)
}

func ftpHomeRel(owner, home string) string {
	home = strings.ReplaceAll(strings.TrimSpace(home), "\\", "/")
	prefix := "/home/" + owner + "/"
	if strings.HasPrefix(home, prefix) {
		return strings.TrimPrefix(home, prefix)
	}
	if home == "/home/"+owner || home == "" {
		return ""
	}
	if strings.HasPrefix(home, "/") {
		return home
	}
	return strings.TrimPrefix(home, "/")
}

func ftpNameFromLogin(owner, login string) string {
	prefix := owner + "_"
	if strings.HasPrefix(login, prefix) {
		return strings.TrimPrefix(login, prefix)
	}
	return login
}
