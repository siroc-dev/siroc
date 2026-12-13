//go:build linux

package files

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/siroc-dev/siroc/internal/rpc"
	"github.com/siroc-dev/siroc/internal/security"
	"github.com/siroc-dev/siroc/internal/validate"
)

type Manager struct {
	HomeRoot   string
	user       string
	extraRoots []string
}

// For returns a per-request manager that may also open this account's site
// document roots when they live outside the home.
func (m *Manager) For(username string, roots []string) *Manager {
	if m == nil {
		m = &Manager{}
	}
	cp := *m
	cp.user = username
	cp.extraRoots = append([]string(nil), roots...)
	return &cp
}

func (m *Manager) allow() []string {
	if m == nil || m.user == "" {
		return nil
	}
	return cleanSiteRoots(m.HomeRoot, m.user, m.extraRoots)
}

type helperReq struct {
	Op       string   `json:"op"`
	Path     string   `json:"path"`
	Dest     string   `json:"dest,omitempty"`
	Content  string   `json:"content,omitempty"`
	Encoding string   `json:"encoding,omitempty"`
	Mode     string   `json:"mode,omitempty"`
	URL      string   `json:"url,omitempty"`
	Query    string   `json:"query,omitempty"`
	Name     string   `json:"name,omitempty"`
	Home     string   `json:"home"`
	Roots    []string `json:"roots,omitempty"`
}

type helperResp struct {
	OK        bool                `json:"ok"`
	Error     string              `json:"error,omitempty"`
	Entries   []rpc.FileEntry     `json:"entries,omitempty"`
	Content   string              `json:"content,omitempty"`
	Dest      string              `json:"dest,omitempty"`
	Hits      []rpc.FileSearchHit `json:"hits,omitempty"`
	Truncated bool                `json:"truncated,omitempty"`
}

func (m *Manager) resolve(username, rel string) (abs, home string, uid, gid int, err error) {
	if err := validate.LinuxUser(username); err != nil {
		return "", "", 0, 0, err
	}
	u, err := user.Lookup(username)
	if err != nil {
		return "", "", 0, 0, err
	}
	uid, _ = strconv.Atoi(u.Uid)
	gid, _ = strconv.Atoi(u.Gid)
	home, err = filepath.Abs(u.HomeDir)
	if err != nil {
		return "", "", 0, 0, err
	}
	if resolved, e := filepath.EvalSymlinks(home); e == nil {
		home = resolved
	}
	roots := m.allow()
	candidate, err := candidatePath(filepath.ToSlash(home), rel, roots)
	if err != nil {
		return "", "", 0, 0, err
	}
	abs, err = filepath.Abs(candidate)
	if err != nil {
		return "", "", 0, 0, err
	}
	check := abs
	if st, e := os.Lstat(abs); e == nil {
		if st.Mode()&os.ModeSymlink != 0 {
			if r, e2 := filepath.EvalSymlinks(abs); e2 == nil {
				check = r
			}
		} else if r, e2 := filepath.EvalSymlinks(abs); e2 == nil {
			check = r
		}
	} else if os.IsNotExist(e) {
		if r, e2 := filepath.EvalSymlinks(filepath.Dir(abs)); e2 == nil {
			check = filepath.Join(r, filepath.Base(abs))
		}
	}
	if !pathAllowed(filepath.ToSlash(home), filepath.ToSlash(check), roots) {
		return "", "", 0, 0, fmt.Errorf("path is outside the account home")
	}
	if trashHolds(filepath.ToSlash(home), filepath.ToSlash(abs)) || trashHolds(filepath.ToSlash(home), filepath.ToSlash(check)) {
		return "", "", 0, 0, fmt.Errorf("open Trash to manage deleted files")
	}
	return abs, home, uid, gid, nil
}

func (m *Manager) call(uid, gid int, req helperReq) (*helperResp, error) {
	self, err := os.Executable()
	if err != nil {
		return nil, err
	}
	if len(req.Roots) == 0 {
		req.Roots = m.allow()
	}
	raw, err := json.Marshal(req)
	if err != nil {
		return nil, err
	}
	cmd := exec.Command(self, "file-helper")
	cmd.SysProcAttr = &syscall.SysProcAttr{
		Credential: &syscall.Credential{Uid: uint32(uid), Gid: uint32(gid)},
	}
	cmd.Stdin = bytes.NewReader(raw)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		msg := strings.TrimSpace(stderr.String())
		if msg == "" {
			msg = err.Error()
		}
		return nil, fmt.Errorf("file helper: %s", msg)
	}
	var resp helperResp
	if err := json.Unmarshal(out, &resp); err != nil {
		return nil, err
	}
	if !resp.OK {
		return nil, fmt.Errorf("%s", resp.Error)
	}
	return &resp, nil
}

// catAsUser streams a file the agent cannot read as root, using the account's
// own credentials. The helper writes the bytes to stdout and errors to stderr.
func (m *Manager) catAsUser(abs, home string, uid, gid int) (io.ReadCloser, error) {
	if uid <= 0 {
		return nil, fmt.Errorf("permission denied")
	}
	self, err := os.Executable()
	if err != nil {
		return nil, err
	}
	raw, err := json.Marshal(helperReq{Op: "cat", Path: abs, Home: home, Roots: m.allow()})
	if err != nil {
		return nil, err
	}
	cmd := exec.Command(self, "file-helper")
	cmd.SysProcAttr = &syscall.SysProcAttr{
		Credential: &syscall.Credential{Uid: uint32(uid), Gid: uint32(gid)},
	}
	cmd.Stdin = bytes.NewReader(raw)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	return &userFile{stdout: stdout, cmd: cmd, stderr: &stderr}, nil
}

type userFile struct {
	stdout io.ReadCloser
	cmd    *exec.Cmd
	stderr *bytes.Buffer
	done   bool
	err    error
}

func (u *userFile) Read(p []byte) (int, error) {
	n, err := u.stdout.Read(p)
	if err == io.EOF {
		if werr := u.finish(); werr != nil && n == 0 {
			return 0, werr
		}
	}
	return n, err
}

func (u *userFile) Close() error {
	_ = u.stdout.Close()
	return u.finish()
}

func (u *userFile) finish() error {
	if u.done {
		return u.err
	}
	u.done = true
	werr := u.cmd.Wait()
	if werr != nil {
		msg := strings.TrimSpace(u.stderr.String())
		if msg == "" {
			msg = werr.Error()
		}
		u.err = fmt.Errorf("%s", msg)
		return u.err
	}
	return nil
}

func (m *Manager) List(username, rel string, root bool) (*rpc.FileListResp, error) {
	if root {
		return m.rootList(rel)
	}
	abs, home, uid, gid, err := m.resolve(username, rel)
	if err != nil {
		return nil, err
	}
	if trashHolds(filepath.ToSlash(home), filepath.ToSlash(abs)) {
		return nil, fmt.Errorf("open Trash to manage deleted files")
	}
	resp, err := m.call(uid, gid, helperReq{Op: "list", Path: abs, Home: home})
	if err != nil {
		return nil, err
	}
	showPath := displayPath(filepath.ToSlash(home), filepath.ToSlash(abs))
	jail := ""
	if !within(filepath.ToSlash(home), filepath.ToSlash(abs)) {
		jail = matchedRoot(m.allow(), filepath.ToSlash(abs))
	}
	if resp.Entries == nil {
		resp.Entries = []rpc.FileEntry{}
	}
	return &rpc.FileListResp{Path: showPath, AbsPath: abs, Jail: jail, Roots: m.allow(), Entries: resp.Entries}, nil
}

func (m *Manager) DirSizes(username, rel, name string, root bool) (*rpc.FileListResp, error) {
	if name != "" {
		var err error
		name, err = cleanDirSizeName(name)
		if err != nil {
			return nil, err
		}
	}
	if root {
		abs, err := resolveRoot(rel)
		if err != nil {
			return nil, err
		}
		if skipDirSize(abs) {
			return nil, fmt.Errorf("that folder is not measured")
		}
		resp, err := runHelper(helperReq{Op: "dirsizes", Path: abs, Home: "/", Name: name})
		if err != nil {
			return nil, err
		}
		if resp.Entries == nil {
			resp.Entries = []rpc.FileEntry{}
		}
		return &rpc.FileListResp{Path: filepath.ToSlash(abs), AbsPath: abs, Root: true, Entries: resp.Entries}, nil
	}
	abs, home, uid, gid, err := m.resolve(username, rel)
	if err != nil {
		return nil, err
	}
	if skipDirSize(abs) {
		return nil, fmt.Errorf("that folder is not measured")
	}
	resp, err := m.call(uid, gid, helperReq{Op: "dirsizes", Path: abs, Home: home, Name: name})
	if err != nil {
		return nil, err
	}
	if resp.Entries == nil {
		resp.Entries = []rpc.FileEntry{}
	}
	return &rpc.FileListResp{Path: displayPath(filepath.ToSlash(home), filepath.ToSlash(abs)), AbsPath: abs, Entries: resp.Entries}, nil
}

func (m *Manager) Read(username, rel string, root bool) (*rpc.FileContentResp, error) {
	if root {
		return m.rootRead(rel)
	}
	abs, home, uid, gid, err := m.resolve(username, rel)
	if err != nil {
		return nil, err
	}
	resp, err := m.call(uid, gid, helperReq{Op: "read", Path: abs, Home: home})
	if err != nil {
		return nil, err
	}
	return &rpc.FileContentResp{Path: rel, AbsPath: abs, Content: resp.Content}, nil
}

func (m *Manager) Write(username, rel, content string, root bool) error {
	if root {
		return m.rootWrite(rel, content, "")
	}
	abs, home, uid, gid, err := m.resolve(username, rel)
	if err != nil {
		return err
	}
	_, err = m.call(uid, gid, helperReq{Op: "write", Path: abs, Home: home, Content: content})
	m.ownPath(abs)
	return err
}

func (m *Manager) Mkdir(username, rel string, root bool) error {
	if root {
		return m.rootMkdir(rel)
	}
	abs, home, uid, gid, err := m.resolve(username, rel)
	if err != nil {
		return err
	}
	_, err = m.call(uid, gid, helperReq{Op: "mkdir", Path: abs, Home: home})
	m.ownPath(abs)
	return err
}

func (m *Manager) Delete(username, rel string, root bool) error {
	return m.moveToTrash(username, rel, root)
}

func (m *Manager) Rename(username, rel, dest string, root bool) error {
	if root {
		return m.rootRename(rel, dest)
	}
	src, home, uid, gid, err := m.resolve(username, rel)
	if err != nil {
		return err
	}
	dst, _, _, _, err := m.resolve(username, dest)
	if err != nil {
		return err
	}
	_, err = m.call(uid, gid, helperReq{Op: "rename", Path: src, Dest: dst, Home: home})
	m.ownPath(dst)
	return err
}

func (m *Manager) Chmod(username, rel, mode string, root bool) error {
	if root {
		return m.rootChmod(rel, mode)
	}
	abs, home, uid, gid, err := m.resolve(username, rel)
	if err != nil {
		return err
	}
	if _, err := strconv.ParseUint(mode, 8, 32); err != nil {
		return fmt.Errorf("invalid mode")
	}
	_, err = m.call(uid, gid, helperReq{Op: "chmod", Path: abs, Home: home, Mode: mode})
	return err
}

func (m *Manager) Upload(username, rel string, r io.Reader, root bool) error {
	const max = MaxUpload
	var abs string
	uid, gid := 0, 0
	if root {
		p, err := resolveRoot(rel)
		if err != nil {
			return err
		}
		if protectedRoot(p) {
			return fmt.Errorf("cannot write to a system path")
		}
		abs = p
	} else {
		p, _, u, g, err := m.resolve(username, rel)
		if err != nil {
			return err
		}
		abs, uid, gid = p, u, g
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0755); err != nil {
		return err
	}
	tmp := abs + ".cp-uploading"
	_ = os.Remove(tmp)
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	if err != nil {
		return err
	}
	n, err := io.Copy(f, io.LimitReader(r, max+1))
	closeErr := f.Close()
	if err != nil {
		_ = os.Remove(tmp)
		return err
	}
	if closeErr != nil {
		_ = os.Remove(tmp)
		return closeErr
	}
	if n > max {
		_ = os.Remove(tmp)
		return fmt.Errorf("file too large to upload (max 10GB)")
	}
	_ = os.Remove(abs)
	if err := os.Rename(tmp, abs); err != nil {
		if cpErr := exec.Command("cp", "-a", tmp, abs).Run(); cpErr != nil {
			_ = os.Remove(tmp)
			return err
		}
		_ = os.Remove(tmp)
	}
	if uid > 0 {
		_ = os.Chown(abs, uid, gid)
	}
	m.ownPath(abs)
	return security.ScanUpload(abs)
}

func HelperMain() {
	var req helperReq
	if err := json.NewDecoder(os.Stdin).Decode(&req); err != nil {
		writeHelper(helperResp{Error: err.Error()})
		return
	}
	if req.Op == "cat" {
		helperCat(req)
		return
	}
	if err := stillJailed(req.Home, req.Path, req.Roots); err != nil {
		writeHelper(helperResp{Error: err.Error()})
		return
	}
	if req.Dest != "" {
		if err := stillJailed(req.Home, req.Dest, req.Roots); err != nil {
			writeHelper(helperResp{Error: err.Error()})
			return
		}
	}
	resp, err := runHelper(req)
	if err != nil {
		writeHelper(helperResp{Error: err.Error()})
		return
	}
	writeHelper(resp)
}

func helperCat(req helperReq) {
	fail := func(err error) {
		if err == nil {
			return
		}
		fmt.Fprintln(os.Stderr, err.Error())
		os.Exit(1)
	}
	if err := stillJailed(req.Home, req.Path, req.Roots); err != nil {
		fail(err)
	}
	st, err := os.Lstat(req.Path)
	if err != nil {
		fail(err)
		return
	}
	if st.Mode()&os.ModeSymlink != 0 {
		target, err := filepath.EvalSymlinks(req.Path)
		if err != nil {
			fail(err)
			return
		}
		if err := stillJailed(req.Home, target, req.Roots); err != nil {
			fail(fmt.Errorf("cannot download a symlink"))
			return
		}
		req.Path = target
		st, err = os.Lstat(req.Path)
		if err != nil {
			fail(err)
			return
		}
	}
	if !st.Mode().IsRegular() {
		fail(fmt.Errorf("cannot download"))
		return
	}
	if st.Size() > MaxUpload {
		fail(fmt.Errorf("file too large to download (max 10GB)"))
		return
	}
	f, err := os.Open(req.Path)
	if err != nil {
		fail(err)
		return
	}
	defer f.Close()
	_, err = io.Copy(os.Stdout, io.LimitReader(f, st.Size()))
	fail(err)
}

func stillJailed(home, target string, roots []string) error {
	h := slashClean(home)
	if h == "/" {
		t := slashClean(target)
		if t == "" || t == "." || strings.HasPrefix(t, "..") {
			return fmt.Errorf("path is outside the account home")
		}
		return nil
	}
	if !pathAllowed(h, slashClean(target), roots) {
		return fmt.Errorf("path is outside the account home")
	}
	return nil
}

func runHelper(req helperReq) (helperResp, error) {
	switch req.Op {
	case "list":
		fis, err := os.ReadDir(req.Path)
		if err != nil {
			return helperResp{}, err
		}
		var entries []rpc.FileEntry
		for _, e := range fis {
			info, err := e.Info()
			if err != nil || info.Name() == TrashDirName {
				continue
			}
			full := filepath.Join(req.Path, info.Name())
			entries = append(entries, rpc.FileEntry{
				Name:    info.Name(),
				Path:    displayPath(req.Home, filepath.ToSlash(full)),
				IsDir:   followsDir(full, info),
				Size:    info.Size(),
				Mode:    fmt.Sprintf("%04o", info.Mode().Perm()),
				ModTime: info.ModTime().UTC().Format(time.RFC3339),
			})
		}
		if entries == nil {
			entries = []rpc.FileEntry{}
		}
		sortEntries(entries)
		return helperResp{OK: true, Entries: entries}, nil
	case "dirsizes":
		if req.Name != "" {
			name, err := cleanDirSizeName(req.Name)
			if err != nil {
				return helperResp{}, err
			}
			full := filepath.Join(req.Path, name)
			info, err := os.Lstat(full)
			if err != nil || skipDirSize(full) || !followsDir(full, info) {
				return helperResp{}, fmt.Errorf("folder not found")
			}
			n, partial, err := dirBytes(full)
			if err != nil {
				return helperResp{}, err
			}
			return helperResp{OK: true, Entries: []rpc.FileEntry{{
				Name:    name,
				Path:    displayPath(req.Home, filepath.ToSlash(full)),
				IsDir:   true,
				Size:    n,
				Partial: partial,
			}}}, nil
		}
		fis, err := os.ReadDir(req.Path)
		if err != nil {
			return helperResp{}, err
		}
		var entries []rpc.FileEntry
		for _, e := range fis {
			name := e.Name()
			if name == TrashDirName || name == "." || name == ".." {
				continue
			}
			full := filepath.Join(req.Path, name)
			info, err := e.Info()
			if err != nil || skipDirSize(full) || !followsDir(full, info) {
				continue
			}
			n, partial, err := dirBytes(full)
			if err != nil {
				continue
			}
			entries = append(entries, rpc.FileEntry{
				Name:    name,
				Path:    displayPath(req.Home, filepath.ToSlash(full)),
				IsDir:   true,
				Size:    n,
				Partial: partial,
			})
		}
		if entries == nil {
			entries = []rpc.FileEntry{}
		}
		return helperResp{OK: true, Entries: entries}, nil
	case "read":
		st, err := os.Stat(req.Path)
		if err != nil {
			return helperResp{}, err
		}
		if st.IsDir() {
			return helperResp{}, fmt.Errorf("path is a directory")
		}
		if st.Size() > 2<<20 {
			return helperResp{}, fmt.Errorf("file too large to edit (max 2MB)")
		}
		b, err := os.ReadFile(req.Path)
		if err != nil {
			return helperResp{}, err
		}
		if !validate.Printable(string(b)) {
			return helperResp{}, fmt.Errorf("file is binary")
		}
		return helperResp{OK: true, Content: string(b)}, nil
	case "write":
		payload := []byte(req.Content)
		if req.Encoding == "base64" {
			decoded, err := base64.StdEncoding.DecodeString(req.Content)
			if err != nil {
				return helperResp{}, fmt.Errorf("invalid upload encoding")
			}
			payload = decoded
		}
		if err := os.MkdirAll(filepath.Dir(req.Path), 0755); err != nil {
			return helperResp{}, err
		}
		if err := os.WriteFile(req.Path, payload, 0644); err != nil {
			return helperResp{}, err
		}
		return helperResp{OK: true}, nil
	case "mkdir":
		if err := os.MkdirAll(req.Path, 0755); err != nil {
			return helperResp{}, err
		}
		return helperResp{OK: true}, nil
	case "delete":
		if err := os.RemoveAll(req.Path); err != nil {
			return helperResp{}, err
		}
		return helperResp{OK: true}, nil
	case "trash":
		return helperTrash(req)
	case "rename":
		if err := os.MkdirAll(filepath.Dir(req.Dest), 0755); err != nil {
			return helperResp{}, err
		}
		dest := uniquePath(req.Dest)
		if err := os.Rename(req.Path, dest); err != nil {
			if err2 := copyPath(req.Path, dest); err2 != nil {
				return helperResp{}, err
			}
			if err := os.RemoveAll(req.Path); err != nil {
				return helperResp{}, err
			}
		}
		return helperResp{OK: true, Dest: dest}, nil
	case "chmod":
		parsed, err := strconv.ParseUint(req.Mode, 8, 32)
		if err != nil {
			return helperResp{}, fmt.Errorf("invalid mode")
		}
		if err := os.Chmod(req.Path, fs.FileMode(parsed)); err != nil {
			return helperResp{}, err
		}
		return helperResp{OK: true}, nil
	case "extract":
		dest := req.Dest
		if dest == "" {
			dest = uniquePath(filepath.Join(filepath.Dir(req.Path), stripArchiveName(filepath.Base(req.Path))))
		}
		if err := extractArchive(req.Path, dest); err != nil {
			return helperResp{}, err
		}
		return helperResp{OK: true, Dest: dest}, nil
	case "copy":
		if err := copyPath(req.Path, req.Dest); err != nil {
			return helperResp{}, err
		}
		return helperResp{OK: true, Dest: req.Dest}, nil
	case "fetch":
		if err := curlFetch(req.Path, req.URL); err != nil {
			return helperResp{}, err
		}
		return helperResp{OK: true, Dest: req.Path}, nil
	case "search":
		hits, trunc := runSearch(req.Path, req.Home, req.Query)
		return helperResp{OK: true, Hits: hits, Truncated: trunc}, nil
	default:
		return helperResp{}, fmt.Errorf("unknown file op")
	}
}

func sortEntries(entries []rpc.FileEntry) {
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].IsDir != entries[j].IsDir {
			return entries[i].IsDir
		}
		return strings.ToLower(entries[i].Name) < strings.ToLower(entries[j].Name)
	})
}

func writeHelper(resp helperResp) {
	if resp.Error == "" {
		resp.OK = true
	}
	_ = json.NewEncoder(os.Stdout).Encode(resp)
}
