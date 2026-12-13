package api

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"html"
	"io"
	"io/fs"
	"log"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/siroc-dev/siroc/internal/auth"
	"github.com/siroc-dev/siroc/internal/config"
	"github.com/siroc-dev/siroc/internal/dbmgmt"
	"github.com/siroc-dev/siroc/internal/files"
	"github.com/siroc-dev/siroc/internal/panelcert"
	"github.com/siroc-dev/siroc/internal/rpc"
	"github.com/siroc-dev/siroc/internal/secret"
	"github.com/siroc-dev/siroc/internal/siteopts"
	"github.com/siroc-dev/siroc/internal/store"
	"github.com/siroc-dev/siroc/internal/validate"
	"github.com/siroc-dev/siroc/internal/version"
)

type Server struct {
	Cfg         config.Config
	Store       *store.Store
	Auth        *auth.Service
	Agent       *rpc.Client
	Static      fs.FS
	installWake chan struct{}
	gitBusy     sync.Map
}

func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(middleware.RealIP)
	r.Use(middleware.Recoverer)
	r.Use(s.secureHeaders)
	r.Use(s.originCheck)

	r.Get("/api/setup/status", s.setupStatus)
	r.Post("/api/setup", s.setup)
	r.Post("/api/login", s.login)
	r.Get("/api/login/captcha", s.loginCaptcha)
	r.Post("/api/logout", s.logout)
	r.Post("/api/hooks/git/{token}", s.gitWebhook)
	r.Put("/api/hooks/git/{token}", s.gitWebhook)
	r.Get("/api/brand", s.getBrand)
	r.Get("/brand/logo", s.serveBrandFile("logo"))
	r.Get("/brand/favicon", s.serveBrandFile("favicon"))
	r.Get("/api/i18n", s.listI18n)
	r.Get("/api/i18n/{code}", s.getI18n)

	r.Group(func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Get("/api/me", s.me)
		r.Post("/api/me/password", s.changePassword)
		r.Post("/api/me/stack", s.acceptStack)
		r.Post("/api/me/return", s.returnAdmin)
		r.Get("/api/dashboard", s.dashboard)
		r.Get("/api/usage", s.userUsage)
		r.Get("/api/password/suggest", s.suggestPassword)

		r.Get("/api/accounts", s.listAccounts)
		r.Post("/api/accounts", s.createAccount)
		r.Get("/api/accounts/{username}/password", s.showAccountPassword)
		r.Put("/api/accounts/{username}/password", s.setAccountPassword)
		r.Put("/api/accounts/{username}/access", s.setAccountAccess)
		r.Put("/api/accounts/{username}/waf", s.setAccountWAF)
		r.Post("/api/accounts/{username}/login-as", s.loginAs)
		r.Post("/api/accounts/{username}/suspend", s.suspendAccount)
		r.Post("/api/accounts/{username}/unsuspend", s.unsuspendAccount)
		r.Put("/api/accounts/{username}/cli", s.setAccountCLI)
		r.Delete("/api/accounts/{username}", s.deleteAccount)

		r.Get("/api/ftp", s.listFTP)
		r.Post("/api/ftp", s.createFTP)
		r.Get("/api/ftp/{id}/password", s.showFTPPassword)
		r.Put("/api/ftp/{id}/password", s.setFTPPassword)
		r.Delete("/api/ftp/{id}", s.deleteFTP)

		r.Get("/api/files", s.listFiles)
		r.Get("/api/files/sizes", s.fileSizes)
		r.Get("/api/files/content", s.readFile)
		r.Put("/api/files/content", s.writeFile)
		r.Post("/api/files/mkdir", s.mkdir)
		r.Post("/api/files/rename", s.renameFile)
		r.Post("/api/files/chmod", s.chmodFile)
		r.Post("/api/files/copy", s.copyFile)
		r.Post("/api/files/extract", s.extractFile)
		r.Post("/api/files/archive", s.archiveFile)
		r.Delete("/api/files", s.deleteFile)
		r.Get("/api/files/trash", s.listTrash)
		r.Post("/api/files/trash/restore", s.restoreTrash)
		r.Delete("/api/files/trash", s.deleteTrash)
		r.Post("/api/files/trash/empty", s.emptyTrash)
		r.Post("/api/files/upload", s.uploadFile)
		r.Get("/api/files/download", s.downloadFile)
		r.Get("/api/files/lsp", s.fileLSP)
		r.Get("/api/files/lsp-status", s.fileLSPStatus)
		r.Get("/api/term", s.terminalWS)

		r.Get("/api/software/php-versions", s.phpVersions)
		r.Get("/api/php/extensions", s.phpExtensions)
		r.Get("/api/accounts/{username}/php", s.getAccountPHP)
		r.Put("/api/accounts/{username}/php", s.setAccountPHP)
		r.Group(func(r chi.Router) {
			r.Use(s.requireAdmin)
			r.Get("/api/software", s.listSoftware)
			r.Post("/api/software/install", s.installSoftware)
			r.Get("/api/software/jobs", s.listInstallJobs)
			r.Get("/api/software/logs/{name}", s.installLog)
			r.Delete("/api/software/jobs/{id}", s.cancelInstallJob)
			r.Post("/api/software/clean-temp", s.cleanInstallTemp)
			r.Post("/api/software/clean-log", s.cleanInstallLog)
			r.Post("/api/software/service", s.softwareService)
			r.Post("/api/software/cli", s.setCLI)
			r.Get("/api/software/redis", s.redisSettings)
			r.Put("/api/software/redis", s.setRedisSettings)
			r.Put("/api/software/redis/conf", s.setRedisConf)
			r.Get("/api/ssl/letsencrypt", s.leSettings)
			r.Put("/api/ssl/letsencrypt", s.setLESettings)
			r.Post("/api/ssl/letsencrypt/account", s.createLEAccount)
			r.Post("/api/php/extensions", s.installPHPExt)
			r.Get("/api/security/firewall", s.firewallStatus)
			r.Post("/api/security/firewall/enable", s.firewallEnable)
			r.Post("/api/security/firewall/rules", s.firewallAdd)
			r.Post("/api/security/firewall/delete", s.firewallDelete)
			r.Post("/api/security/firewall/addresses", s.firewallAddress)
			r.Get("/api/security/waf", s.wafStatus)
			r.Get("/api/security/waf/rules", s.wafRules)
			r.Post("/api/security/waf", s.wafSetMode)
			r.Get("/api/security/av", s.avStatus)
			r.Post("/api/security/av/update", s.avUpdate)
			r.Post("/api/security/av/scan", s.avScan)
			r.Post("/api/security/av/amwscan", s.amwScan)
			r.Get("/api/security/av/amwscan", s.amwScanJob)
			r.Get("/api/security/scanners", s.scannersStatus)
			r.Post("/api/security/scan", s.runScanner)
			r.Get("/api/security/scans/{id}", s.scannerReport)
			r.Get("/api/security/logs", s.scannerLogs)
			r.Get("/api/security/logs/{id}", s.scannerLog)
			r.Get("/api/monitoring", s.systemStats)
			r.Get("/api/apache/status", s.apacheStatus)
			r.Get("/api/nginx/status", s.nginxStatus)
			r.Get("/api/webserver/optimize", s.webOptimize)
			r.Put("/api/webserver/optimize", s.setWebOptimize)
			r.Get("/api/php-fpm/status", s.phpFpmStatus)
			r.Get("/api/mysql/status", s.mysqlStatus)
			r.Get("/api/mariadb/status", s.mariadbStatus)
			r.Get("/api/redis/status", s.redisStatus)
			r.Post("/api/redis/start", s.startRedis)
			r.Get("/api/databases/monitor", s.dbMonitor)
			r.Get("/api/databases/config", s.dbConfig)
			r.Put("/api/databases/config", s.setDBConfig)
			r.Get("/api/logs", s.logStatus)
			r.Put("/api/logs", s.setLogRetention)
			r.Post("/api/logs/cloudflare", s.refreshCloudflare)
			r.Get("/api/system-logs", s.systemLogs)
			r.Get("/api/panel/update", s.panelUpdateStatus)
			r.Post("/api/panel/update", s.panelUpdate)
		})

		r.Get("/api/sites", s.listSites)
		r.Post("/api/sites", s.createSite)
		r.Post("/api/sites/delete", s.deleteSites)
		r.Post("/api/sites/rebuild", s.rebuildSites)
		r.Get("/api/sites/default", s.getDefaultSite)
		r.Get("/api/sites/bandwidth", s.siteBandwidth)
		r.Put("/api/sites/default", s.setDefaultSite)
		r.Patch("/api/sites/{id}", s.updateSite)
		r.Post("/api/sites/{id}/rename", s.renameSite)
		r.Post("/api/sites/{id}/move", s.moveSite)
		r.Post("/api/sites/{id}/ssl", s.issueSiteSSL)
		r.Get("/api/sites/{id}/config", s.siteConfig)
		r.Post("/api/sites/{id}/config/test", s.testSiteConfig)
		r.Post("/api/sites/{id}/config", s.saveSiteConfig)
		r.Post("/api/sites/{id}/config/reset", s.resetSiteConfig)
		r.Get("/api/sites/{id}/ssl", s.siteSSLInfo)
		r.Post("/api/sites/{id}/ssl/custom", s.installCustomSSL)
		r.Delete("/api/sites/{id}/ssl", s.disableSiteSSL)
		r.Post("/api/sites/{id}/app", s.siteApp)
		r.Post("/api/sites/{id}/runtime", s.siteRuntime)
		r.Post("/api/sites/{id}/wordpress", s.installWordPress)
		r.Get("/api/sites/{id}/stats", s.siteStatsInfo)
		r.Post("/api/sites/{id}/stats", s.siteStatsInfo)
		r.Get("/api/sites/{id}/stats.html", s.siteStatsHTML)
		r.Get("/api/sites/{id}/logs", s.siteLogs)
		r.Post("/api/sites/{id}/logs/clear", s.clearSiteLogs)
		r.Post("/api/sites/{id}/cache/purge", s.purgeSiteCache)
		r.Get("/api/sites/{id}/cache-disk", s.siteCacheDisk)
		r.Put("/api/sites/{id}/waf", s.setSiteWAF)
		r.Get("/api/sites/{id}/waf/rules", s.siteWAFRules)
		r.Put("/api/sites/{id}/waf/rules", s.siteWAFRules)
		r.Put("/api/sites/{id}/waf/paths", s.setSiteWAFPaths)
		r.Get("/api/sites/{id}/git", s.getSiteGit)
		r.Put("/api/sites/{id}/git", s.putSiteGit)
		r.Post("/api/sites/{id}/git/branches", s.gitBranches)
		r.Post("/api/sites/{id}/git/token", s.rotateSiteGitToken)
		r.Post("/api/sites/{id}/git/deploy", s.deploySiteGit)
		r.Delete("/api/sites/{id}", s.deleteSite)

		r.Get("/api/databases", s.listDatabases)
		r.Get("/api/databases/suggest", s.suggestDatabase)
		r.Post("/api/databases", s.createDatabase)
		r.Post("/api/databases/sync", s.syncDatabases)
		r.Put("/api/databases/{id}/create", s.setDatabaseCreate)
		r.Put("/api/databases/{id}/access", s.setDatabaseAccess)
		r.Delete("/api/databases/{id}", s.deleteDatabase)
		r.Get("/api/databases/{id}/password", s.showDatabasePassword)
		r.Put("/api/databases/{id}/password", s.setDatabasePassword)
		r.Get("/api/databases/engine", s.dbEngine)
		r.Post("/api/databases/phpmyadmin/root", s.pmaRoot)
		r.Post("/api/databases/{id}/phpmyadmin", s.pmaAutologin)
		r.Get("/api/databases/{id}/export", s.exportDatabase)
		r.Post("/api/databases/{id}/import", s.importDatabase)
		r.Get("/api/databases/{id}/import-log", s.importDatabaseLog)
		r.Post("/api/files/fetch", s.fetchFile)
		r.Post("/api/files/search", s.searchFiles)
		r.Get("/api/backup/dests", s.listBackupDests)
		r.Post("/api/backup/dests", s.createBackupDest)
		r.Put("/api/backup/dests/{id}", s.updateBackupDest)
		r.Delete("/api/backup/dests/{id}", s.deleteBackupDest)
		r.Get("/api/backup/jobs", s.listBackupJobs)
		r.Post("/api/backup/jobs/{id}/cancel", s.cancelBackupJob)
		r.Post("/api/backup/run", s.runBackup)
		r.Get("/api/backup/crons", s.listBackupCrons)
		r.Post("/api/backup/crons", s.createBackupCron)
		r.Put("/api/backup/crons/{id}", s.setBackupCron)
		r.Put("/api/backup/accounts/{username}", s.setAccountBackup)
		r.Delete("/api/backup/crons/{id}", s.deleteBackupCron)
		r.Post("/api/backup/restore", s.restoreBackup)
		r.Post("/api/backup/restore/upload", s.uploadRestore)
		r.Get("/api/backup/inspect", s.inspectBackup)
		r.Get("/api/rclone", s.rcloneStatus)
		r.Post("/api/rclone/remotes", s.rcloneCreate)
		r.Put("/api/rclone/remotes/{name}", s.rcloneUpdate)
		r.Delete("/api/rclone/remotes/{name}", s.rcloneDelete)
		r.Post("/api/rclone/list", s.rcloneList)
		r.Post("/api/rclone/run", s.rcloneRun)
		r.Get("/api/rclone/run", s.rcloneJob)
		r.Post("/api/rclone/run/cancel", s.rcloneCancel)
		r.Put("/api/accounts/{username}/quota", s.setAccountQuota)
		r.Get("/api/quota", s.listQuota)
		r.Get("/api/accounts/redis", s.listAccountRedis)
		r.Get("/api/accounts/{username}/redis", s.getAccountRedis)
		r.Put("/api/accounts/{username}/redis", s.setAccountRedis)
		r.Handle("/pma", s.pmaProxy())
		r.Handle("/pma/*", s.pmaProxy())
	})
	r.Group(func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Use(s.requireAdmin)
		r.Get("/api/os/updates", s.osUpdateStatus)
		r.Post("/api/os/updates", s.osUpdate)
		r.Post("/api/migrate/directadmin/list", s.migrateDiscover)
		r.Post("/api/migrate/directadmin/size", s.migrateSize)
		r.Post("/api/migrate/directadmin", s.migrateStart)
		r.Get("/api/migrate/directadmin/machine", s.migrateMachine)
		r.Get("/api/migrate/directadmin", s.migrateJob)
		r.Get("/api/sysops", s.sysopsStatus)
		r.Post("/api/sysops", s.sysopsApply)
		r.Get("/api/sysops/disk", s.sysopsDisk)
		r.Get("/api/sysops/raid", s.raidStatus)
		r.Post("/api/sysops/raid/install", s.raidInstall)
		r.Post("/api/sysops/raid", s.raidCreate)
		r.Get("/api/sysops/hosts", s.listHosts)
		r.Post("/api/sysops/hosts", s.createHost)
		r.Put("/api/sysops/hosts/{id}", s.updateHost)
		r.Delete("/api/sysops/hosts/{id}", s.deleteHost)
		r.Get("/api/sysops/nfs", s.nfsStatus)
		r.Post("/api/sysops/nfs/install", s.nfsInstall)
		r.Post("/api/sysops/nfs/service", s.nfsService)
		r.Post("/api/sysops/nfs/exports", s.nfsExportCreate)
		r.Put("/api/sysops/nfs/exports/{id}", s.nfsExportUpdate)
		r.Delete("/api/sysops/nfs/exports/{id}", s.nfsExportDelete)
		r.Post("/api/sysops/nfs/mounts", s.nfsMountCreate)
		r.Put("/api/sysops/nfs/mounts/{id}", s.nfsMountUpdate)
		r.Delete("/api/sysops/nfs/mounts/{id}", s.nfsMountDelete)
		r.Post("/api/sysops/nfs/mounts/{id}/{action}", s.nfsMountAct)
		r.Get("/api/supervisor", s.supervisorStatus)
		r.Post("/api/supervisor/install", s.supervisorInstall)
		r.Post("/api/supervisor/service", s.supervisorService)
		r.Post("/api/supervisor/reload", s.supervisorReload)
		r.Post("/api/supervisor/programs", s.supervisorCreate)
		r.Put("/api/supervisor/programs/{name}", s.supervisorUpdate)
		r.Delete("/api/supervisor/programs/{name}", s.supervisorDelete)
		r.Post("/api/supervisor/programs/{name}/{action}", s.supervisorCtl)
		r.Get("/api/supervisor/programs/{name}/log", s.supervisorLog)
		r.Put("/api/settings/panel", s.putPanelSettings)
		r.Get("/api/settings/certificate", s.panelCertificate)
		r.Post("/api/settings/certificate", s.issuePanelCertificate)
		r.Post("/api/settings/brand/{kind}", s.uploadBrand)
		r.Delete("/api/settings/brand/{kind}", s.deleteBrand)
		r.Put("/api/settings/i18n/default", s.putI18nDefault)
		r.Get("/api/settings/i18n/template", s.i18nTemplate)
		r.Post("/api/settings/i18n", s.uploadI18n)
		r.Delete("/api/settings/i18n/{code}", s.deleteI18n)
		r.Get("/api/settings/services", s.listPanelServices)
		r.Put("/api/settings/services/monitor", s.putServiceMonitor)
	})

	r.Get("/login", loginPage)
	if s.Static != nil {
		fileServer(r, "/", s.Static)
	}
	return r
}

func (s *Server) ListenAndServe() error {
	s.StartInstallQueue()
	go s.runMigrateApply()
	go s.applyStoredSites()
	s.prepareFirstRun()
	h := s.Router()
	if s.Cfg.DisableTLS {
		log.Printf("siroc-panel listening http://%s", s.Cfg.ListenAddr)
		return http.ListenAndServe(s.Cfg.ListenAddr, h)
	}
	if err := ensureTLS(s.Cfg.TLSCert, s.Cfg.TLSKey); err != nil {
		return err
	}
	srv := &http.Server{
		Addr:    s.Cfg.ListenAddr,
		Handler: h,
		TLSConfig: &tls.Config{
			MinVersion:     tls.VersionTLS12,
			GetCertificate: panelcert.NewLoader(s.Cfg.TLSCert, s.Cfg.TLSKey),
		},
	}
	log.Printf("siroc-panel listening https://%s", s.Cfg.ListenAddr)
	return srv.ListenAndServeTLS("", "")
}

type ctxKey int

const userKey ctxKey = 1

func (s *Server) requireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sid := auth.SessionID(r)
		if sid == "" {
			writeErr(w, http.StatusUnauthorized, fmt.Errorf("unauthorized"))
			return
		}
		u, err := s.Store.GetSessionUser(sid)
		if err != nil {
			writeErr(w, http.StatusUnauthorized, fmt.Errorf("unauthorized"))
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userKey, u)))
	})
}

func currentUser(r *http.Request) *store.PanelUser {
	u, _ := r.Context().Value(userKey).(*store.PanelUser)
	return u
}

func (s *Server) loginCaptcha(w http.ResponseWriter, r *http.Request) {
	ip := auth.ClientIP(r)
	if !s.Auth.NeedCaptcha(ip) {
		writeJSON(w, http.StatusOK, map[string]any{"required": false})
		return
	}
	ch, err := s.Auth.IssueCaptcha(ip)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"required": true, "captcha": ch})
}

func (s *Server) writeLoginErr(w http.ResponseWriter, ip string, status int, err error) {
	body := map[string]any{"error": err.Error(), "captchaRequired": s.Auth.NeedCaptcha(ip)}
	if s.Auth.NeedCaptcha(ip) {
		if ch, cerr := s.Auth.IssueCaptcha(ip); cerr == nil {
			body["captcha"] = ch
		}
	}
	writeJSON(w, status, body)
}

func formLogin(r *http.Request) bool {
	ct := strings.ToLower(strings.TrimSpace(r.Header.Get("Content-Type")))
	if i := strings.Index(ct, ";"); i >= 0 {
		ct = strings.TrimSpace(ct[:i])
	}
	return ct == "application/x-www-form-urlencoded" || ct == "multipart/form-data"
}

func (s *Server) replyLogin(w http.ResponseWriter, r *http.Request, browser bool, ip string, status int, err error) {
	if !browser {
		s.writeLoginErr(w, ip, status, err)
		return
	}
	http.Redirect(w, r, "/login?error="+url.QueryEscape(err.Error()), http.StatusSeeOther)
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	ip := auth.ClientIP(r)
	browser := formLogin(r)
	if !s.Auth.AllowLogin(ip) {
		auth.LogFailure(ip, "")
		s.replyLogin(w, r, browser, ip, http.StatusTooManyRequests, fmt.Errorf("too many login attempts"))
		return
	}
	var username, password, captchaID, captcha string
	if browser {
		if err := r.ParseForm(); err != nil {
			s.replyLogin(w, r, true, ip, http.StatusBadRequest, fmt.Errorf("invalid form"))
			return
		}
		username = strings.TrimSpace(r.FormValue("username"))
		password = r.FormValue("password")
		captchaID = strings.TrimSpace(r.FormValue("captchaId"))
		captcha = strings.TrimSpace(r.FormValue("captcha"))
	} else {
		var body struct {
			Username  string `json:"username"`
			Password  string `json:"password"`
			CaptchaID string `json:"captchaId"`
			Captcha   string `json:"captcha"`
		}
		if !decode(w, r, &body) {
			return
		}
		username = body.Username
		password = body.Password
		captchaID = body.CaptchaID
		captcha = body.Captcha
	}
	if s.Auth.NeedCaptcha(ip) && !s.Auth.CheckCaptcha(ip, captchaID, captcha) {
		s.replyLogin(w, r, browser, ip, http.StatusBadRequest, fmt.Errorf("captcha required"))
		return
	}
	u, err := s.Store.GetPanelUserByName(username)
	if err != nil || !auth.Check(u.PasswordHash, password) {
		s.Auth.Fail(ip)
		auth.LogFailure(ip, username)
		s.replyLogin(w, r, browser, ip, http.StatusUnauthorized, fmt.Errorf("invalid credentials"))
		return
	}
	s.Auth.OK(ip)
	if acc, err := s.Store.GetAccountByName(u.Username); err == nil && acc.Suspended {
		s.Auth.Fail(ip)
		auth.LogFailure(ip, username)
		s.replyLogin(w, r, browser, ip, http.StatusUnauthorized, fmt.Errorf("account is suspended"))
		return
	}
	sid, err := s.Store.CreateSession(u.ID, 0, 7*24*time.Hour)
	if err != nil {
		if browser {
			s.replyLogin(w, r, true, ip, http.StatusInternalServerError, err)
			return
		}
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	auth.LogSuccess(ip, u.Username)
	s.Auth.SetCookie(w, sid, !s.Cfg.DisableTLS)
	s.Auth.ClearReturnCookie(w, !s.Cfg.DisableTLS)
	if browser {
		http.Redirect(w, r, "/", http.StatusSeeOther)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"username": u.Username, "role": u.Role})
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	if sid := auth.SessionID(r); sid != "" {
		_ = s.Store.DeleteSession(sid)
	}
	s.Auth.ClearCookie(w, !s.Cfg.DisableTLS)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) me(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	agentOK := false
	if health, err := s.Agent.Health(); err == nil && health != nil && health.OK {
		agentOK = true
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"username":     u.Username,
		"role":         u.Role,
		"impersonator": u.Impersonator,
		"admin":        isAdmin(u),
		"version":      version.Current(),
		"timezone":     serverTimezone(),
		"agentOk":      agentOK,
		"stackPrompt":  isAdmin(u) && s.stackPromptPending(),
	})
}

func (s *Server) changePassword(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Current string `json:"current"`
		Next    string `json:"next"`
	}
	if !decode(w, r, &body) {
		return
	}
	u := currentUser(r)
	if !auth.Check(u.PasswordHash, body.Current) {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("current password is wrong"))
		return
	}
	if !auth.ValidPassword(body.Next) {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("password must be at least 8 characters"))
		return
	}
	hash, err := auth.Hash(body.Next)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	if err := s.Store.UpdatePassword(u.ID, hash); err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	if acc, err := s.Store.GetAccountByName(u.Username); err == nil {
		if err := s.Agent.UserPassword(acc.Username, body.Next); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if enc, err := s.encryptPassword(body.Next); err == nil {
			_ = s.Store.UpdateAccountPassword(acc.Username, enc)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) dashboard(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var accounts, sites, dbs int
	var err error
	if isAdmin(u) {
		accounts, sites, dbs, err = s.Store.Counts()
	} else if acc, aerr := s.Store.GetAccountByName(u.Username); aerr == nil {
		accounts = 1
		sites, err = s.Store.CountSites(acc.ID)
		if err == nil {
			dbs, err = s.Store.CountDatabases(acc.ID)
		}
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	health, herr := s.Agent.Health()
	agentOK := herr == nil && health != nil && health.OK
	resp := map[string]any{
		"accounts":  accounts,
		"sites":     sites,
		"databases": dbs,
		"agentOk":   agentOK,
	}
	if isAdmin(u) {
		if st, err := s.Agent.SystemStats(); err == nil && st != nil {
			resp["hostname"] = st.Hostname
			resp["cpuPercent"] = st.CPU.Percent
			resp["cpuCores"] = st.CPU.Cores
			resp["memPercent"] = st.Memory.Percent
			resp["memUsed"] = st.Memory.Used
			resp["memTotal"] = st.Memory.Total
			if disks := dashboardDisks(st.Disks); len(disks) > 0 {
				root := disks[0]
				for _, d := range disks {
					if d.Mount == "/" {
						root = d
						break
					}
				}
				resp["diskPercent"] = root.Percent
				resp["diskUsed"] = root.Used
				resp["diskTotal"] = root.Total
				resp["disks"] = disks
			}
			resp["load1"] = st.Load.One
			resp["load5"] = st.Load.Five
			resp["load15"] = st.Load.Fifteen
			resp["uptimeSec"] = st.UptimeSec
			resp["network"] = st.Network
			resp["diskIO"] = st.DiskIO
			resp["ioWaitPct"] = st.IOWaitPct
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) userUsage(w http.ResponseWriter, r *http.Request) {
	st, err := s.Agent.SystemStats()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	accounts, err := s.Store.ListAccounts()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	by := map[string]rpc.UserUsage{}
	for _, x := range st.Users {
		by[x.User] = x
	}
	u := currentUser(r)
	admin := isAdmin(u)
	out := make([]rpc.UserUsage, 0, len(accounts))
	for _, a := range accounts {
		if !admin && a.Username != u.Username {
			continue
		}
		if x, ok := by[a.Username]; ok {
			out = append(out, x)
			continue
		}
		out = append(out, rpc.UserUsage{User: a.Username})
	}
	s.addSiteDisk(out)
	writeJSON(w, http.StatusOK, out)
}

// addSiteDisk counts each website document root that lives outside the account home.
// A root inside the home is already part of the home du.
func (s *Server) addSiteDisk(users []rpc.UserUsage) {
	if len(users) == 0 || s.Store == nil || s.Agent == nil {
		return
	}
	sites, err := s.Store.ListSites()
	if err != nil || len(sites) == 0 {
		return
	}
	items := make([]rpc.SiteDiskItem, 0, len(sites))
	for _, site := range sites {
		if site.Username == "" || site.DocRoot == "" {
			continue
		}
		items = append(items, rpc.SiteDiskItem{User: site.Username, Path: site.DocRoot})
	}
	if len(items) == 0 {
		return
	}
	extra, err := s.Agent.SiteDisk(rpc.SiteDiskReq{Home: s.Cfg.HomeRoot, Items: items})
	if err != nil {
		return
	}
	for i := range users {
		users[i].DiskUsed += extra[users[i].User]
	}
}

func (s *Server) systemStats(w http.ResponseWriter, _ *http.Request) {
	st, err := s.Agent.SystemStats()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	s.addSiteDisk(st.Users)
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) apacheStatus(w http.ResponseWriter, _ *http.Request) {
	st, err := s.Agent.ApacheStatus()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) nginxStatus(w http.ResponseWriter, _ *http.Request) {
	st, err := s.Agent.NginxStatus()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) webOptimize(w http.ResponseWriter, r *http.Request) {
	ram, _ := strconv.Atoi(r.URL.Query().Get("ramGB"))
	st, err := s.Agent.WebOptimize(ram)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) setWebOptimize(w http.ResponseWriter, r *http.Request) {
	var body rpc.WebOptimizeApply
	if !decode(w, r, &body) {
		return
	}
	st, err := s.Agent.SetWebOptimize(body)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) phpFpmStatus(w http.ResponseWriter, _ *http.Request) {
	st, err := s.Agent.PHPFPMStatus()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) mysqlStatus(w http.ResponseWriter, _ *http.Request) {
	st, err := s.Agent.DBStatus("mysql")
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) mariadbStatus(w http.ResponseWriter, _ *http.Request) {
	st, err := s.Agent.DBStatus("mariadb")
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) redisStatus(w http.ResponseWriter, _ *http.Request) {
	st, err := s.Agent.RedisStatus()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) startRedis(w http.ResponseWriter, _ *http.Request) {
	if err := s.Agent.RedisStart(); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	st, err := s.Agent.RedisStatus()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) dbMonitor(w http.ResponseWriter, _ *http.Request) {
	st, err := s.Agent.DatabasesMonitor()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) listAccounts(w http.ResponseWriter, r *http.Request) {
	list, err := s.Store.ListAccounts()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	if !isAdmin(currentUser(r)) {
		name := currentUser(r).Username
		filtered := list[:0]
		for _, a := range list {
			if a.Username == name {
				filtered = append(filtered, a)
			}
		}
		list = filtered
		if list == nil {
			list = []store.Account{}
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) createAccount(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
		SSH      *bool  `json:"ssh"`
		FTP      *bool  `json:"ftp"`
	}
	if !decode(w, r, &body) {
		return
	}
	if err := validate.LinuxUser(body.Username); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if !auth.ValidPassword(body.Password) {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("password must be at least 8 characters"))
		return
	}
	if existing, err := s.Store.GetPanelUserByName(body.Username); err == nil && existing.Role == "admin" {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("username is a panel administrator"))
		return
	}
	ssh, ftp := true, true
	if body.SSH != nil {
		ssh = *body.SSH
	}
	if body.FTP != nil {
		ftp = *body.FTP
	}
	u, err := s.Agent.UserCreate(body.Username, body.Password, ssh, ftp)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	enc, err := s.encryptPassword(body.Password)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	hash, err := auth.Hash(body.Password)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	if err := s.Store.UpsertHostPanelUser(u.Username, hash); err != nil {
		_ = s.Agent.UserDelete(u.Username)
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	acc, err := s.Store.CreateAccount(u.Username, u.UID, u.GID, enc, ssh, ftp)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"account": acc, "password": body.Password})
}

func (s *Server) suspendAccount(w http.ResponseWriter, r *http.Request) {
	s.setSuspended(w, r, true)
}

func (s *Server) unsuspendAccount(w http.ResponseWriter, r *http.Request) {
	s.setSuspended(w, r, false)
}

func (s *Server) setSuspended(w http.ResponseWriter, r *http.Request, suspended bool) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	username := chi.URLParam(r, "username")
	if _, err := s.Store.GetAccountByName(username); err != nil {
		writeErr(w, http.StatusNotFound, fmt.Errorf("account not found"))
		return
	}
	if err := s.Agent.UserSuspend(username, suspended); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	_ = s.Store.SetAccountSuspended(username, suspended)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) setAccountCLI(w http.ResponseWriter, r *http.Request) {
	username := chi.URLParam(r, "username")
	if !s.allowAccount(w, r, username) {
		return
	}
	if _, err := s.Store.GetAccountByName(username); err != nil {
		writeErr(w, http.StatusNotFound, fmt.Errorf("account not found"))
		return
	}
	var body rpc.UserCLIReq
	if !decode(w, r, &body) {
		return
	}
	body.Username = username
	if err := s.Agent.UserCLI(body); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := s.Store.UpdateAccountCLI(username, body.PHP, body.Python, body.Node); err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	acc, _ := s.Store.GetAccountByName(username)
	writeJSON(w, http.StatusOK, acc)
}

func (s *Server) deleteAccount(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
		return
	}
	username := chi.URLParam(r, "username")
	if _, err := s.Store.GetAccountByName(username); err != nil {
		writeErr(w, http.StatusNotFound, fmt.Errorf("account not found"))
		return
	}
	s.removeAccountFTP(username)
	sites, _ := s.Store.ListSites()
	for _, st := range sites {
		if st.Username == username {
			_ = s.Agent.SiteDelete(username, st.Domain)
			_ = s.Store.DeleteSite(st.ID)
		}
	}
	dbs, _ := s.Store.ListDatabases()
	for _, d := range dbs {
		if d.Username == username {
			_ = s.Agent.DBDrop(rpc.DBDropReq{DBName: d.DBName, DBUser: d.DBUser, Engine: d.Engine, Hosts: dbmgmt.ExpandStored(d.AccessHosts)})
			_ = s.Store.DeleteDatabase(d.ID)
		}
	}
	if err := s.Agent.UserDelete(username); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	_ = s.Store.DeleteHostPanelUser(username)
	_ = s.Store.DeleteAccount(username)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) accountOrErr(w http.ResponseWriter, r *http.Request, username string) (*store.Account, bool) {
	if username == "" && !isAdmin(currentUser(r)) {
		username = currentUser(r).Username
	}
	acc, err := s.Store.GetAccountByName(username)
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("unknown hosting account"))
		return nil, false
	}
	if !s.allowAccount(w, r, acc.Username) {
		return nil, false
	}
	return acc, true
}

func (s *Server) fileUser(w http.ResponseWriter, r *http.Request, username string) (name string, root bool, ok bool) {
	if username == "root" {
		if !isAdmin(currentUser(r)) {
			writeErr(w, http.StatusForbidden, fmt.Errorf("admin only"))
			return "", false, false
		}
		return "root", true, true
	}
	acc, ok := s.accountOrErr(w, r, username)
	if !ok {
		return "", false, false
	}
	return acc.Username, false, true
}

// fileRoots are this account's document roots that sit outside the home.
// The file manager opens those paths as themselves instead of joining them onto the home.
func (s *Server) fileRoots(username string, root bool) []string {
	if root || username == "" || username == "root" || s.Store == nil {
		return nil
	}
	sites, err := s.Store.ListSites()
	if err != nil {
		return nil
	}
	var out []string
	seen := map[string]struct{}{}
	for _, site := range sites {
		if site.Username != username {
			continue
		}
		p := strings.TrimSpace(strings.ReplaceAll(site.DocRoot, "\\", "/"))
		if p == "" || p == "/" || strings.Contains(p, "..") {
			continue
		}
		if _, ok := seen[p]; ok {
			continue
		}
		seen[p] = struct{}{}
		out = append(out, p)
	}
	return out
}

func (s *Server) listFiles(w http.ResponseWriter, r *http.Request) {
	username, root, ok := s.fileUser(w, r, r.URL.Query().Get("user"))
	if !ok {
		return
	}
	out, err := s.Agent.FileList(username, r.URL.Query().Get("path"), root, s.fileRoots(username, root)...)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) fileSizes(w http.ResponseWriter, r *http.Request) {
	username, root, ok := s.fileUser(w, r, r.URL.Query().Get("user"))
	if !ok {
		return
	}
	out, err := s.Agent.FileDirSizes(username, r.URL.Query().Get("path"), r.URL.Query().Get("name"), root, s.fileRoots(username, root)...)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) readFile(w http.ResponseWriter, r *http.Request) {
	username, root, ok := s.fileUser(w, r, r.URL.Query().Get("user"))
	if !ok {
		return
	}
	out, err := s.Agent.FileRead(username, r.URL.Query().Get("path"), root, s.fileRoots(username, root)...)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) writeFile(w http.ResponseWriter, r *http.Request) {
	var body struct {
		User    string `json:"user"`
		Path    string `json:"path"`
		Content string `json:"content"`
	}
	if !decode(w, r, &body) {
		return
	}
	username, root, ok := s.fileUser(w, r, body.User)
	if !ok {
		return
	}
	if err := s.Agent.FileWrite(username, body.Path, body.Content, root, s.fileRoots(username, root)...); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) mkdir(w http.ResponseWriter, r *http.Request) {
	var body struct {
		User string `json:"user"`
		Path string `json:"path"`
	}
	if !decode(w, r, &body) {
		return
	}
	username, root, ok := s.fileUser(w, r, body.User)
	if !ok {
		return
	}
	if err := s.Agent.FileMkdir(username, body.Path, root, s.fileRoots(username, root)...); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) renameFile(w http.ResponseWriter, r *http.Request) {
	var body struct {
		User string `json:"user"`
		Path string `json:"path"`
		Dest string `json:"dest"`
	}
	if !decode(w, r, &body) {
		return
	}
	username, root, ok := s.fileUser(w, r, body.User)
	if !ok {
		return
	}
	if err := s.Agent.FileRename(username, body.Path, body.Dest, root, s.fileRoots(username, root)...); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) chmodFile(w http.ResponseWriter, r *http.Request) {
	var body struct {
		User string `json:"user"`
		Path string `json:"path"`
		Mode string `json:"mode"`
	}
	if !decode(w, r, &body) {
		return
	}
	username, root, ok := s.fileUser(w, r, body.User)
	if !ok {
		return
	}
	if err := s.Agent.FileChmod(username, body.Path, body.Mode, root, s.fileRoots(username, root)...); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) copyFile(w http.ResponseWriter, r *http.Request) {
	var body struct {
		User string `json:"user"`
		Path string `json:"path"`
		Dest string `json:"dest"`
	}
	if !decode(w, r, &body) {
		return
	}
	username, root, ok := s.fileUser(w, r, body.User)
	if !ok {
		return
	}
	if err := s.Agent.FileCopy(username, body.Path, body.Dest, root, s.fileRoots(username, root)...); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) extractFile(w http.ResponseWriter, r *http.Request) {
	var body struct {
		User string `json:"user"`
		Path string `json:"path"`
	}
	if !decode(w, r, &body) {
		return
	}
	username, root, ok := s.fileUser(w, r, body.User)
	if !ok {
		return
	}
	out, err := s.Agent.FileExtract(username, body.Path, root, s.fileRoots(username, root)...)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) archiveFile(w http.ResponseWriter, r *http.Request) {
	var body struct {
		User string `json:"user"`
		Path string `json:"path"`
	}
	if !decode(w, r, &body) {
		return
	}
	username, root, ok := s.fileUser(w, r, body.User)
	if !ok {
		return
	}
	out, err := s.Agent.FileArchive(username, body.Path, root, s.fileRoots(username, root)...)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) deleteFile(w http.ResponseWriter, r *http.Request) {
	username, root, ok := s.fileUser(w, r, r.URL.Query().Get("user"))
	if !ok {
		return
	}
	if err := s.Agent.FileDelete(username, r.URL.Query().Get("path"), root, s.fileRoots(username, root)...); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) listTrash(w http.ResponseWriter, r *http.Request) {
	username, root, ok := s.fileUser(w, r, r.URL.Query().Get("user"))
	if !ok {
		return
	}
	out, err := s.Agent.FileTrash(username, root, s.fileRoots(username, root)...)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) restoreTrash(w http.ResponseWriter, r *http.Request) {
	var body struct {
		User string `json:"user"`
		ID   string `json:"id"`
	}
	if !decode(w, r, &body) {
		return
	}
	username, root, ok := s.fileUser(w, r, body.User)
	if !ok {
		return
	}
	out, err := s.Agent.FileTrashRestore(username, body.ID, root, s.fileRoots(username, root)...)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) deleteTrash(w http.ResponseWriter, r *http.Request) {
	username, root, ok := s.fileUser(w, r, r.URL.Query().Get("user"))
	if !ok {
		return
	}
	if err := s.Agent.FileTrashDelete(username, r.URL.Query().Get("id"), root, s.fileRoots(username, root)...); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) emptyTrash(w http.ResponseWriter, r *http.Request) {
	var body struct {
		User string `json:"user"`
	}
	if !decode(w, r, &body) {
		return
	}
	username, root, ok := s.fileUser(w, r, body.User)
	if !ok {
		return
	}
	if err := s.Agent.FileTrashEmpty(username, root, s.fileRoots(username, root)...); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) uploadFile(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, files.MaxUpload+8<<20)
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("upload too large or invalid (max 10GB)"))
		return
	}
	username, root, ok := s.fileUser(w, r, r.FormValue("user"))
	if !ok {
		return
	}
	f, hdr, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	defer f.Close()
	dir := strings.TrimSuffix(r.FormValue("path"), "/")
	rel, err := validate.RelUploadPath(r.FormValue("relpath"))
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	name := filepath.Base(hdr.Filename)
	if name == "." || name == string(filepath.Separator) {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid filename"))
		return
	}
	dest := path.Join(dir, name)
	if rel != "" {
		dest = path.Join(dir, rel)
	}
	if dir == "" || dir == "/" {
		if rel != "" {
			dest = "/" + rel
		} else {
			dest = "/" + name
		}
	}
	if err := s.Agent.FileUpload(username, dest, name, f, root, s.fileRoots(username, root)...); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) downloadFile(w http.ResponseWriter, r *http.Request) {
	username, root, ok := s.fileUser(w, r, r.URL.Query().Get("user"))
	if !ok {
		return
	}
	res, err := s.Agent.FileDownload(username, r.URL.Query().Get("path"), root, s.fileRoots(username, root)...)
	if err != nil {
		writeDownloadErr(w, r, http.StatusBadRequest, err)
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

func (s *Server) listSoftware(w http.ResponseWriter, _ *http.Request) {
	list, err := s.Agent.Packages()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) setCLI(w http.ResponseWriter, r *http.Request) {
	var body rpc.CLISetReq
	if !decode(w, r, &body) {
		return
	}
	switch body.Name {
	case "php", "python", "nodejs":
	default:
		writeErr(w, http.StatusBadRequest, fmt.Errorf("CLI switch is only supported for php, python, and nodejs"))
		return
	}
	if err := s.Agent.SetCLI(body.Name, body.Version); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) softwareService(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name   string `json:"name"`
		Action string `json:"action"`
	}
	if !decode(w, r, &body) {
		return
	}
	if err := s.Agent.Service(body.Name, body.Action); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) firewallStatus(w http.ResponseWriter, _ *http.Request) {
	st, err := s.Agent.FirewallStatus()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) firewallEnable(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Enable bool `json:"enable"`
	}
	if !decode(w, r, &body) {
		return
	}
	if err := s.Agent.FirewallEnable(body.Enable); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) firewallAdd(w http.ResponseWriter, r *http.Request) {
	var body rpc.FirewallRuleReq
	if !decode(w, r, &body) {
		return
	}
	if err := s.Agent.FirewallAdd(body); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) firewallAddress(w http.ResponseWriter, r *http.Request) {
	var body rpc.FirewallAddressReq
	if !decode(w, r, &body) {
		return
	}
	if err := s.Agent.FirewallAddress(body); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	s.firewallStatus(w, r)
}

func (s *Server) firewallDelete(w http.ResponseWriter, r *http.Request) {
	var body rpc.FirewallDeleteReq
	if !decode(w, r, &body) {
		return
	}
	if err := s.Agent.FirewallDelete(body.ID); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) wafStatus(w http.ResponseWriter, _ *http.Request) {
	st, err := s.Agent.WAFStatus()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) wafRules(w http.ResponseWriter, r *http.Request) {
	out, err := s.Agent.WAFRules(r.URL.Query().Get("q"), r.URL.Query().Get("pack"), nil)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) wafSetMode(w http.ResponseWriter, r *http.Request) {
	var body rpc.WAFModeReq
	if !decode(w, r, &body) {
		return
	}
	if err := s.Agent.WAFApply(body); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) avStatus(w http.ResponseWriter, _ *http.Request) {
	st, err := s.Agent.AVStatus()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) avUpdate(w http.ResponseWriter, _ *http.Request) {
	if err := s.Agent.AVUpdate(); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) avScan(w http.ResponseWriter, r *http.Request) {
	var body rpc.AVScanReq
	if !decode(w, r, &body) {
		return
	}
	out, err := s.Agent.AVScan(body.Path)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) amwScan(w http.ResponseWriter, r *http.Request) {
	var body rpc.AVScanReq
	if !decode(w, r, &body) {
		return
	}
	out, err := s.Agent.AMWScan(body.Path)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) amwScanJob(w http.ResponseWriter, _ *http.Request) {
	out, err := s.Agent.AMWScanJob()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) redisSettings(w http.ResponseWriter, _ *http.Request) {
	st, err := s.Agent.Redis()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) setRedisSettings(w http.ResponseWriter, r *http.Request) {
	var body rpc.RedisSettings
	if !decode(w, r, &body) {
		return
	}
	if err := s.Agent.SetRedis(body); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	st, _ := s.Agent.Redis()
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) setRedisConf(w http.ResponseWriter, r *http.Request) {
	var body rpc.RedisConfApply
	if !decode(w, r, &body) {
		return
	}
	if err := s.Agent.SetRedisConf(body.Conf); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	st, _ := s.Agent.Redis()
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) scannersStatus(w http.ResponseWriter, _ *http.Request) {
	st, err := s.Agent.Scanners()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) runScanner(w http.ResponseWriter, r *http.Request) {
	var body rpc.ScanReq
	if !decode(w, r, &body) {
		return
	}
	target, err := validate.ScanTarget(body.Target)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	body.Target = target
	out, err := s.Agent.RunScan(body)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) scannerLogs(w http.ResponseWriter, _ *http.Request) {
	list, err := s.Agent.ScanLogs()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) scannerLog(w http.ResponseWriter, r *http.Request) {
	st, err := s.Agent.ScanLog(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, http.StatusNotFound, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) scannerReport(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	ctype, body, err := s.Agent.ScanReport(id)
	if err != nil {
		writeErr(w, http.StatusNotFound, err)
		return
	}
	w.Header().Set("Content-Type", ctype)
	_, _ = w.Write(body)
}

func (s *Server) phpVersions(w http.ResponseWriter, _ *http.Request) {
	list, err := s.Agent.PHPVersions()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) listSites(w http.ResponseWriter, r *http.Request) {
	list, err := s.Store.ListSites()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	if !isAdmin(currentUser(r)) {
		name := currentUser(r).Username
		filtered := list[:0]
		for _, st := range list {
			if st.Username == name {
				filtered = append(filtered, st)
			}
		}
		list = filtered
		if list == nil {
			list = []store.Site{}
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) createSite(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Username   string   `json:"username"`
		Domain     string   `json:"domain"`
		PHPVersion string   `json:"phpVersion"`
		Aliases    []string `json:"aliases"`
		DocRoot    string   `json:"docRoot"`
		Kind       string   `json:"kind"`
		ProxyPass  string   `json:"proxyPass"`
		AppPort    int      `json:"appPort"`
		AppCmd     string   `json:"appCmd"`
		Rewrite    string   `json:"rewrite"`
	}
	if !decode(w, r, &body) {
		return
	}
	acc, ok := s.accountOrErr(w, r, body.Username)
	if !ok {
		return
	}
	typed := strings.TrimSpace(body.Domain)
	ascii, err := validate.ASCIIHost(typed)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	shown := validate.DisplayDomain(ascii)
	body.DocRoot = strings.ReplaceAll(body.DocRoot, typed, ascii)
	if shown != ascii {
		body.DocRoot = strings.ReplaceAll(body.DocRoot, shown, ascii)
	}
	body.Domain = ascii
	aliases, err := validate.DomainAliases(body.Domain, body.Aliases)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := s.claimHostnames(0, body.Domain); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	wanted := append([]string(nil), aliases...)
	aliases, err = s.skipTaken(0, aliases)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	skipped := missingNames(wanted, aliases)
	if body.PHPVersion == "" {
		body.PHPVersion = "8.3"
	}
	kind, err := validate.SiteKind(body.Kind)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	appPort := body.AppPort
	appCmd := strings.TrimSpace(body.AppCmd)
	if validate.IsAppKind(kind) {
		if appCmd == "" {
			appCmd = validate.DefaultAppCmd(kind)
		}
		appCmd, err = validate.AppCommand(appCmd)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if appPort == 0 {
			appPort, err = s.Store.NextAppPort(0)
			if err != nil {
				writeErr(w, http.StatusBadRequest, err)
				return
			}
		}
		if err := validate.AppPort(appPort); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		taken, err := s.Store.AppPortTaken(appPort, 0)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err)
			return
		}
		if taken {
			writeErr(w, http.StatusBadRequest, fmt.Errorf("app port %d is already used", appPort))
			return
		}
		body.ProxyPass = fmt.Sprintf("http://127.0.0.1:%d/", appPort)
	} else if kind == "proxy" {
		if _, err := validate.ProxyURL(body.ProxyPass); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		appPort = 0
		appCmd = ""
	} else if kind == "nginx" {
		body.ProxyPass = ""
		appPort = 0
		appCmd = ""
	} else {
		kind = "php"
		body.ProxyPass = ""
		appPort = 0
		appCmd = ""
		if err := s.requirePHPInstalled(body.PHPVersion); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
	}
	doc, err := validate.DocRoot(s.Cfg.HomeRoot, acc.Username, body.DocRoot, body.Domain)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	rewrite := strings.TrimSpace(body.Rewrite)
	if rewrite != "" {
		if _, err = validate.NginxSnippet(rewrite); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
	}
	req := rpc.SiteWriteReq{
		Username:   acc.Username,
		Domain:     body.Domain,
		DocRoot:    doc,
		PHPVersion: body.PHPVersion,
		Enabled:    true,
		Aliases:    aliases,
		SSL:        true,
		SSLKind:    "local",
		Rewrite:    rewrite,
		FPM:        s.accountFPMPtr(acc),
		Kind:       kind,
		ProxyPass:  body.ProxyPass,
		AppPort:    appPort,
		AppCmd:     appCmd,
		WAF:        s.siteWAF(store.Site{Username: acc.Username, WAFEnabled: true}),
	}
	if err := s.Agent.SiteWrite(req); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	st, err := s.Store.CreateSite(acc.ID, body.Domain, doc, body.PHPVersion, aliases, kind, body.ProxyPass, rewrite, appPort, appCmd)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := s.Store.UpdateSite(st.ID, st.PHPVersion, st.DocRoot, st.Enabled, st.Aliases, true, "", "local", st.Rewrite); err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	st, err = s.Store.GetSite(st.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	st.Skipped = skipped
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) updateSite(w http.ResponseWriter, r *http.Request) {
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
		PHPVersion string            `json:"phpVersion"`
		Enabled    *bool             `json:"enabled"`
		Aliases    []string          `json:"aliases"`
		Rewrite    *string           `json:"rewrite"`
		SSL        *bool             `json:"ssl"`
		SSLKind    *string           `json:"sslKind"`
		DocRoot    *string           `json:"docRoot"`
		Kind       *string           `json:"kind"`
		ProxyPass  *string           `json:"proxyPass"`
		AppPort    *int              `json:"appPort"`
		AppCmd     *string           `json:"appCmd"`
		Options    *siteopts.Options `json:"options"`
	}
	if !decode(w, r, &body) {
		return
	}
	php := st.PHPVersion
	nextKind := st.Kind
	if body.Kind != nil {
		k, kerr := validate.SiteKind(*body.Kind)
		if kerr != nil {
			writeErr(w, http.StatusBadRequest, kerr)
			return
		}
		nextKind = k
	}
	if body.PHPVersion != "" && !validate.IsAppKind(nextKind) && nextKind != "proxy" && nextKind != "nginx" {
		if err := s.requirePHPInstalled(body.PHPVersion); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		php = body.PHPVersion
	}
	enabled := st.Enabled
	if body.Enabled != nil {
		enabled = *body.Enabled
	}
	aliases := st.Aliases
	var skipped []string
	if body.Aliases != nil {
		aliases, err = validate.DomainAliases(st.Domain, body.Aliases)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		wanted := append([]string(nil), aliases...)
		aliases, err = s.skipTaken(st.ID, aliases)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err)
			return
		}
		skipped = missingNames(wanted, aliases)
	}
	rewrite := st.Rewrite
	if body.Rewrite != nil {
		if _, err = validate.NginxSnippet(*body.Rewrite); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		rewrite = strings.TrimSpace(*body.Rewrite)
	}
	doc := st.DocRoot
	if body.DocRoot != nil {
		doc, err = validate.DocRoot(s.Cfg.HomeRoot, st.Username, *body.DocRoot, st.Domain)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
	}
	st.DocRoot = doc
	ssl := st.SSL
	kind := st.SSLKind
	expiry := st.SSLExpiry
	if body.SSLKind != nil {
		switch strings.TrimSpace(*body.SSLKind) {
		case "local":
			ssl = true
			kind = "local"
		case "letsencrypt":
			ssl = true
			kind = "letsencrypt"
		case "custom":
			ssl = true
			kind = "custom"
		case "":
			ssl = false
			kind = ""
		default:
			writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid ssl kind"))
			return
		}
	}
	if body.SSL != nil {
		ssl = *body.SSL
		if ssl && kind == "" {
			kind = "local"
		}
		if !ssl {
			kind = ""
		}
	}
	st.Kind = nextKind
	if body.AppCmd != nil {
		st.AppCmd = strings.TrimSpace(*body.AppCmd)
	}
	if body.AppPort != nil {
		st.AppPort = *body.AppPort
	}
	if body.ProxyPass != nil {
		st.ProxyPass = strings.TrimSpace(*body.ProxyPass)
	}
	if validate.IsAppKind(st.Kind) {
		if st.AppCmd == "" {
			st.AppCmd = validate.DefaultAppCmd(st.Kind)
		}
		cmd, err := validate.AppCommand(st.AppCmd)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		st.AppCmd = cmd
		if st.AppPort == 0 {
			st.AppPort, err = s.Store.NextAppPort(st.ID)
			if err != nil {
				writeErr(w, http.StatusBadRequest, err)
				return
			}
		}
		if err := validate.AppPort(st.AppPort); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		taken, err := s.Store.AppPortTaken(st.AppPort, st.ID)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err)
			return
		}
		if taken {
			writeErr(w, http.StatusBadRequest, fmt.Errorf("app port %d is already used", st.AppPort))
			return
		}
		st.ProxyPass = fmt.Sprintf("http://127.0.0.1:%d/", st.AppPort)
	} else if st.Kind == "proxy" {
		st.AppCmd = ""
		st.AppPort = 0
		if st.ProxyPass == "" {
			writeErr(w, http.StatusBadRequest, fmt.Errorf("proxy URL required"))
			return
		}
		if _, err := validate.ProxyURL(st.ProxyPass); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
	} else if st.Kind == "nginx" {
		st.ProxyPass = ""
		st.AppCmd = ""
		st.AppPort = 0
	} else {
		st.Kind = "php"
		st.ProxyPass = ""
		st.AppCmd = ""
		st.AppPort = 0
	}
	saveOpts := false
	if body.Options != nil {
		norm, nerr := siteopts.Normalize(*body.Options)
		if nerr != nil {
			writeErr(w, http.StatusBadRequest, nerr)
			return
		}
		st.Options = norm
		saveOpts = true
	}
	req := s.siteWriteReq(*st, php, enabled, aliases, ssl, kind, rewrite)
	if err := s.Agent.SiteWrite(req); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if saveOpts {
		raw, merr := siteopts.Marshal(st.Options)
		if merr != nil {
			writeErr(w, http.StatusBadRequest, merr)
			return
		}
		if err := s.Store.UpdateSiteOptions(st.ID, raw); err != nil {
			writeErr(w, http.StatusInternalServerError, err)
			return
		}
	}
	if ssl && kind == "letsencrypt" && body.Aliases != nil {
		out, err := s.Agent.SiteSSL(s.siteSSLReq(st.Username, st.Domain, aliases, ""))
		if err != nil {
			writeErr(w, http.StatusBadRequest, fmt.Errorf("aliases saved locally but Let's Encrypt expand failed: %w", err))
			_ = s.Store.UpdateSite(st.ID, php, doc, enabled, aliases, ssl, expiry, kind, rewrite)
			return
		}
		expiry = out.Expiry
		kind = "letsencrypt"
		req.SSL = true
		req.SSLKind = "letsencrypt"
		_ = s.Agent.SiteWrite(req)
	}
	_ = s.Store.UpdateSite(st.ID, php, doc, enabled, aliases, ssl, expiry, kind, rewrite)
	_ = s.Store.UpdateSiteApp(st.ID, st.Kind, st.ProxyPass, st.AppPort, st.AppCmd)
	st, _ = s.Store.GetSite(id)
	if st != nil {
		st.Skipped = skipped
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) issueSiteSSL(w http.ResponseWriter, r *http.Request) {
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
		Email   string   `json:"email"`
		Domains []string `json:"domains"`
	}
	if r.ContentLength != 0 && !decode(w, r, &body) {
		return
	}
	if err := validate.Email(body.Email); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	certAliases := st.Aliases
	if len(body.Domains) > 0 {
		names, err := validate.CertbotSelection(st.Domain, st.Aliases, body.Domains)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		certAliases = names[1:]
	}
	req := s.siteWriteReq(*st, st.PHPVersion, st.Enabled, st.Aliases, false, "", st.Rewrite)
	if err := s.Agent.SiteWrite(req); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	out, err := s.Agent.SiteSSL(s.siteSSLReq(st.Username, st.Domain, certAliases, body.Email))
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if out == nil || !out.OK {
		msg := "Let's Encrypt failed"
		log := ""
		if out != nil {
			if out.Message != "" {
				msg = out.Message
			}
			log = out.Log
		}
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": msg, "log": log})
		return
	}
	req.SSL = true
	req.SSLKind = "letsencrypt"
	if err := s.Agent.SiteWrite(req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error(), "log": out.Log})
		return
	}
	_ = s.Store.UpdateSite(st.ID, st.PHPVersion, st.DocRoot, st.Enabled, st.Aliases, true, out.Expiry, "letsencrypt", st.Rewrite)
	st, _ = s.Store.GetSite(id)
	writeJSON(w, http.StatusOK, struct {
		*store.Site
		Log string `json:"log,omitempty"`
	}{Site: st, Log: out.Log})
}

func (s *Server) disableSiteSSL(w http.ResponseWriter, r *http.Request) {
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
	req := s.siteWriteReq(*st, st.PHPVersion, st.Enabled, st.Aliases, false, "", st.Rewrite)
	if err := s.Agent.SiteWrite(req); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	_ = s.Store.UpdateSite(st.ID, st.PHPVersion, st.DocRoot, st.Enabled, st.Aliases, false, st.SSLExpiry, "", st.Rewrite)
	st, _ = s.Store.GetSite(id)
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) siteSSLInfo(w http.ResponseWriter, r *http.Request) {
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
	if !st.SSL {
		writeJSON(w, http.StatusOK, rpc.CertInfo{Message: "HTTPS is off"})
		return
	}
	out, err := s.Agent.SiteSSLInfo(rpc.SiteSSLInfoReq{Domain: st.Domain, Kind: st.SSLKind})
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) installCustomSSL(w http.ResponseWriter, r *http.Request) {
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
		Cert string `json:"cert"`
		Key  string `json:"key"`
	}
	if !decode(w, r, &body) {
		return
	}
	if len(body.Cert) > 256<<10 || len(body.Key) > 256<<10 {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("certificate or key is too large"))
		return
	}
	info, err := s.Agent.InstallCustomSSL(rpc.SiteCustomSSLReq{Domain: st.Domain, Cert: body.Cert, Key: body.Key})
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	req := s.siteWriteReq(*st, st.PHPVersion, st.Enabled, st.Aliases, true, "custom", st.Rewrite)
	if err := s.Agent.SiteWrite(req); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	expiry := ""
	if info != nil {
		expiry = info.NotAfter
	}
	_ = s.Store.UpdateSite(st.ID, st.PHPVersion, st.DocRoot, st.Enabled, st.Aliases, true, expiry, "custom", st.Rewrite)
	st, _ = s.Store.GetSite(id)
	writeJSON(w, http.StatusOK, struct {
		*store.Site
		Cert *rpc.CertInfo `json:"certInfo,omitempty"`
	}{Site: st, Cert: info})
}

func (s *Server) siteWriteReq(st store.Site, php string, enabled bool, aliases []string, ssl bool, kind, rewrite string) rpc.SiteWriteReq {
	if ssl && kind == "" {
		kind = "local"
	}
	if !ssl {
		kind = ""
	}
	return rpc.SiteWriteReq{
		Username:   st.Username,
		Domain:     st.Domain,
		DocRoot:    st.DocRoot,
		PHPVersion: php,
		Enabled:    enabled,
		Aliases:    aliases,
		SSL:        ssl,
		SSLKind:    kind,
		Rewrite:    rewrite,
		FPM:        s.accountFPMPtrByName(st.Username),
		Kind:       st.Kind,
		ProxyPass:  st.ProxyPass,
		AppPort:    st.AppPort,
		AppCmd:     st.AppCmd,
		WAF:        s.siteWAF(st),
		WAFRemove:  append([]int(nil), st.WAFDisabledIDs...),
		WAFPaths:   append([]string(nil), st.WAFPaths...),
		Options:    st.Options,
		NginxConf:  st.NginxConf,
		ApacheConf: st.ApacheConf,
	}
}

func (s *Server) siteApp(w http.ResponseWriter, r *http.Request) {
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
	var body rpc.SiteAppReq
	if r.ContentLength != 0 && !decode(w, r, &body) {
		return
	}
	body.Username = st.Username
	body.Domain = st.Domain
	body.DocRoot = st.DocRoot
	body.PHPVersion = st.PHPVersion
	body.ComposerRoot = st.Options.ComposerRoot
	body.LaravelRoot = st.Options.LaravelRoot
	out, err := s.Agent.SiteApp(body)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) siteRuntime(w http.ResponseWriter, r *http.Request) {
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
	if !validate.IsAppKind(st.Kind) {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("this site is not a Node.js, Python, Go, Rust, or Docker app"))
		return
	}
	var body struct {
		Action string `json:"action"`
	}
	if r.ContentLength != 0 && !decode(w, r, &body) {
		return
	}
	out, err := s.Agent.SiteRuntime(rpc.SiteRuntimeReq{
		Username: st.Username,
		Domain:   st.Domain,
		DocRoot:  st.DocRoot,
		Kind:     st.Kind,
		AppPort:  st.AppPort,
		AppCmd:   st.AppCmd,
		Action:   body.Action,
	})
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) repairLinuxAccounts() {
	accs, err := s.Store.ListAccounts()
	if err != nil {
		log.Printf("repair linux users: %v", err)
		return
	}
	for _, a := range accs {
		pw := ""
		if a.PasswordEnc != "" {
			if p, err := s.decryptPassword(a.PasswordEnc); err == nil {
				pw = p
			}
		}
		if _, err := s.Agent.UserEnsure(rpc.UserEnsureReq{
			Username: a.Username,
			UID:      a.LinuxUID,
			GID:      a.LinuxGID,
			Password: pw,
		}); err != nil {
			log.Printf("repair linux user %s: %v", a.Username, err)
			continue
		}
		if err := s.Agent.UserAccess(a.Username, a.SSHEnabled, a.FTPEnabled); err != nil {
			log.Printf("repair access %s: %v", a.Username, err)
		}
	}
}

func (s *Server) applyStoredSites() {
	for i := 0; i < 30; i++ {
		if _, err := s.Agent.Health(); err == nil {
			break
		}
		time.Sleep(500 * time.Millisecond)
	}
	s.repairLinuxAccounts()
	migrated, _ := s.Store.Setting("sites_local_ssl")
	sites, err := s.Store.ListSites()
	if err != nil {
		log.Printf("apply sites: %v", err)
		return
	}
	for _, st := range sites {
		kind := st.SSLKind
		ssl := st.SSL
		if migrated != "1" && kind == "" {
			ssl = true
			kind = "local"
			_ = s.Store.UpdateSite(st.ID, st.PHPVersion, st.DocRoot, st.Enabled, st.Aliases, true, st.SSLExpiry, "local", st.Rewrite)
		}
		if migrated == "1" || !ssl {
			continue
		}
		req := s.siteWriteReq(st, st.PHPVersion, st.Enabled, st.Aliases, true, kind, st.Rewrite)
		if err := s.Agent.SiteWrite(req); err != nil {
			log.Printf("apply ssl %s: %v", st.Domain, err)
		}
	}
	if migrated != "1" {
		_ = s.Store.SetSetting("sites_local_ssl", "1")
	}
}

func (s *Server) skipTaken(exceptID int64, names []string) ([]string, error) {
	taken, err := s.Store.TakenHostnames(exceptID)
	if err != nil {
		return nil, err
	}
	out := make([]string, 0, len(names))
	for _, n := range names {
		if _, ok := taken[strings.ToLower(strings.TrimSpace(n))]; ok {
			continue
		}
		out = append(out, n)
	}
	return out, nil
}

func missingNames(wanted, kept []string) []string {
	have := map[string]struct{}{}
	for _, n := range kept {
		have[n] = struct{}{}
	}
	var out []string
	for _, n := range wanted {
		if _, ok := have[n]; !ok {
			out = append(out, n)
		}
	}
	return out
}

func (s *Server) claimHostnames(exceptID int64, names ...string) error {
	for _, n := range names {
		taken, err := s.Store.HostnameTaken(n, exceptID)
		if err != nil {
			return err
		}
		if taken {
			return fmt.Errorf("%s is already used by another website", n)
		}
	}
	return nil
}

func (s *Server) deleteSite(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid id"))
		return
	}
	st, ok := s.siteForDelete(w, r, id)
	if !ok {
		return
	}
	if err := s.clearDefaultSite(st.Domain); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := s.Agent.SiteDelete(st.Username, st.Domain); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	_ = s.Store.DeleteSite(id)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) deleteSites(w http.ResponseWriter, r *http.Request) {
	var body struct {
		IDs []int64 `json:"ids"`
	}
	if !decode(w, r, &body) {
		return
	}
	seen := map[int64]struct{}{}
	ids := make([]int64, 0, len(body.IDs))
	for _, id := range body.IDs {
		if id <= 0 {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		ids = append(ids, id)
	}
	if len(ids) == 0 {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("select at least one website"))
		return
	}
	if len(ids) > 200 {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("select at most 200 websites"))
		return
	}
	todo := make([]*store.Site, 0, len(ids))
	for _, id := range ids {
		st, ok := s.siteForDelete(w, r, id)
		if !ok {
			return
		}
		todo = append(todo, st)
	}
	var failed []string
	deleted := 0
	for _, st := range todo {
		if err := s.clearDefaultSite(st.Domain); err != nil {
			failed = append(failed, st.Domain+": "+err.Error())
			continue
		}
		if err := s.Agent.SiteDelete(st.Username, st.Domain); err != nil {
			failed = append(failed, st.Domain+": "+err.Error())
			continue
		}
		_ = s.Store.DeleteSite(st.ID)
		deleted++
	}
	if deleted == 0 {
		msg := "could not delete the selected websites"
		if len(failed) > 0 {
			msg = failed[0]
		}
		writeErr(w, http.StatusBadRequest, fmt.Errorf("%s", msg))
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "deleted": deleted, "failed": failed})
}

func (s *Server) siteForDelete(w http.ResponseWriter, r *http.Request, id int64) (*store.Site, bool) {
	st, err := s.Store.GetSite(id)
	if err != nil {
		writeErr(w, http.StatusNotFound, fmt.Errorf("site not found"))
		return nil, false
	}
	if !s.allowAccount(w, r, st.Username) {
		return nil, false
	}
	return st, true
}

func replaceSiteDomainPath(home, oldDomain, newDomain, doc string) string {
	doc = strings.TrimSpace(doc)
	if doc == "" || oldDomain == "" || oldDomain == newDomain {
		return doc
	}
	oldBase := filepath.Join(home, "domains", oldDomain)
	newBase := filepath.Join(home, "domains", newDomain)
	clean := filepath.Clean(doc)
	if clean == oldBase || strings.HasPrefix(clean, oldBase+string(os.PathSeparator)) {
		return newBase + strings.TrimPrefix(clean, oldBase)
	}
	slash := strings.ReplaceAll(doc, "\\", "/")
	relOld := "domains/" + oldDomain
	relNew := "domains/" + newDomain
	if slash == relOld || strings.HasPrefix(slash, relOld+"/") {
		return relNew + strings.TrimPrefix(slash, relOld)
	}
	return doc
}

func replaceSiteOptionPaths(home, oldDomain, newDomain string, opt siteopts.Options) (siteopts.Options, bool) {
	changed := false
	if next := replaceSiteDomainPath(home, oldDomain, newDomain, opt.ComposerRoot); next != opt.ComposerRoot {
		opt.ComposerRoot = next
		changed = true
	}
	if next := replaceSiteDomainPath(home, oldDomain, newDomain, opt.LaravelRoot); next != opt.LaravelRoot {
		opt.LaravelRoot = next
		changed = true
	}
	if opt.Cache != nil {
		if next := replaceSiteDomainPath(home, oldDomain, newDomain, opt.Cache.Path); next != opt.Cache.Path {
			opt.Cache.Path = next
			changed = true
		}
	}
	return opt, changed
}

func (s *Server) retargetDomainDir(home, oldDomain, newDomain string, st *store.Site) error {
	doc := replaceSiteDomainPath(home, oldDomain, newDomain, st.DocRoot)
	opt, optChanged := replaceSiteOptionPaths(home, oldDomain, newDomain, st.Options)
	var git *store.SiteGit
	if row, err := s.Store.GetSiteGit(st.ID); err == nil {
		if next := replaceSiteDomainPath(home, oldDomain, newDomain, row.Path); next != row.Path {
			row.Path = next
			git = row
		}
	}
	docChanged := doc != st.DocRoot
	if !docChanged && !optChanged && git == nil {
		return nil
	}
	st.DocRoot = doc
	st.Options = opt
	if err := s.Agent.SiteWrite(s.siteWriteReq(*st, st.PHPVersion, st.Enabled, st.Aliases, st.SSL, st.SSLKind, st.Rewrite)); err != nil {
		return fmt.Errorf("update %s after the folder rename: %w", st.Domain, err)
	}
	if docChanged {
		if err := s.Store.UpdateSite(st.ID, st.PHPVersion, doc, st.Enabled, st.Aliases, st.SSL, st.SSLExpiry, st.SSLKind, st.Rewrite); err != nil {
			return err
		}
	}
	if optChanged {
		raw, err := siteopts.Marshal(opt)
		if err != nil {
			return err
		}
		if err := s.Store.UpdateSiteOptions(st.ID, raw); err != nil {
			return err
		}
	}
	if git != nil {
		if err := s.Store.UpsertSiteGit(git); err != nil {
			return err
		}
	}
	return nil
}

func (s *Server) renameSite(w http.ResponseWriter, r *http.Request) {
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
		Domain string `json:"domain"`
	}
	if !decode(w, r, &body) {
		return
	}
	newDomain, err := validate.ASCIIHost(body.Domain)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if newDomain == st.Domain {
		writeJSON(w, http.StatusOK, st)
		return
	}
	if err := s.claimHostnames(st.ID, newDomain); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	aliases := make([]string, 0, len(st.Aliases))
	for _, a := range st.Aliases {
		if a != newDomain {
			aliases = append(aliases, a)
		}
	}
	home, _, err := validate.HomeJail(s.Cfg.HomeRoot, st.Username)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	doc := replaceSiteDomainPath(home, st.Domain, newDomain, st.DocRoot)
	kind := st.SSLKind
	expiry := st.SSLExpiry
	if st.SSL {
		kind = "local"
		expiry = ""
	}
	next := *st
	next.Domain = newDomain
	next.DocRoot = doc
	next.Aliases = aliases
	req := s.siteWriteReq(next, st.PHPVersion, st.Enabled, aliases, st.SSL, kind, st.Rewrite)
	if err := s.Agent.SiteRename(rpc.SiteRenameReq{SiteWriteReq: req, OldDomain: st.Domain}); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := s.Store.RenameSite(st.ID, newDomain, st.PHPVersion, doc, st.Enabled, aliases, st.SSL, expiry, kind, st.Rewrite); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	_ = s.Store.UpdateSiteApp(st.ID, st.Kind, st.ProxyPass, st.AppPort, st.AppCmd)
	sites, err := s.Store.ListSites()
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("website renamed, but the folder paths were not updated: %w", err))
		return
	}
	for i := range sites {
		if sites[i].Username != st.Username {
			continue
		}
		if err := s.retargetDomainDir(home, st.Domain, newDomain, &sites[i]); err != nil {
			writeErr(w, http.StatusBadRequest, fmt.Errorf("website renamed, but %w", err))
			return
		}
	}
	if current, err := s.Store.Setting("default_site"); err == nil && current == st.Domain {
		if err := s.Agent.SetDefaultSite(newDomain); err != nil {
			writeErr(w, http.StatusBadRequest, fmt.Errorf("website renamed, but the default website was not moved: %w", err))
			return
		}
		if err := s.Store.SetSetting("default_site", newDomain); err != nil {
			writeErr(w, http.StatusBadRequest, fmt.Errorf("website renamed, but the default website was not moved: %w", err))
			return
		}
	}
	st, _ = s.Store.GetSite(id)
	writeJSON(w, http.StatusOK, st)
}

func swapAccountPath(s, oldHome, newHome, oldUser, newUser, domain string) string {
	if s == "" || oldUser == "" || oldUser == newUser {
		return s
	}
	if oldHome != "" && newHome != "" {
		s = strings.ReplaceAll(s, filepath.ToSlash(oldHome), filepath.ToSlash(newHome))
		s = strings.ReplaceAll(s, oldHome, newHome)
	}
	slug := strings.ReplaceAll(domain, ".", "_")
	return strings.ReplaceAll(s, oldUser+"-"+slug, newUser+"-"+slug)
}

func (s *Server) moveSite(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(currentUser(r)) {
		writeErr(w, http.StatusForbidden, fmt.Errorf("only an administrator can move a website"))
		return
	}
	st, ok := s.siteFromID(w, r)
	if !ok {
		return
	}
	var body struct {
		Username string `json:"username"`
	}
	if !decode(w, r, &body) {
		return
	}
	username := strings.TrimSpace(body.Username)
	if err := validate.LinuxUser(username); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if username == st.Username {
		writeJSON(w, http.StatusOK, st)
		return
	}
	acc, err := s.Store.GetAccountByName(username)
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("account not found"))
		return
	}
	if acc.Suspended {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("that account is suspended"))
		return
	}
	oldAbs, err := validate.DocRoot(s.Cfg.HomeRoot, st.Username, st.DocRoot, st.Domain)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	newAbs, err := validate.DocRoot(s.Cfg.HomeRoot, username, validate.Rehome(s.Cfg.HomeRoot, st.Username, username, oldAbs), st.Domain)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	oldHome, _, err := validate.HomeJail(s.Cfg.HomeRoot, st.Username)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	newHome, _, err := validate.HomeJail(s.Cfg.HomeRoot, username)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	next := *st
	next.Username = username
	next.AccountID = acc.ID
	next.DocRoot = newAbs
	next.NginxConf = swapAccountPath(st.NginxConf, oldHome, newHome, st.Username, username, st.Domain)
	next.ApacheConf = swapAccountPath(st.ApacheConf, oldHome, newHome, st.Username, username, st.Domain)
	if strings.HasPrefix(next.Options.ComposerRoot, "/") {
		next.Options.ComposerRoot = validate.Rehome(s.Cfg.HomeRoot, st.Username, username, next.Options.ComposerRoot)
	}
	if strings.HasPrefix(next.Options.LaravelRoot, "/") {
		next.Options.LaravelRoot = validate.Rehome(s.Cfg.HomeRoot, st.Username, username, next.Options.LaravelRoot)
	}
	req := s.siteWriteReq(next, st.PHPVersion, st.Enabled, st.Aliases, st.SSL, st.SSLKind, st.Rewrite)
	if err := s.Agent.SiteMove(rpc.SiteMoveReq{SiteWriteReq: req, OldUsername: st.Username, OldDocRoot: oldAbs}); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := s.Store.MoveSiteAccount(st.ID, acc.ID, newAbs); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if next.NginxConf != st.NginxConf || next.ApacheConf != st.ApacheConf {
		_ = s.Store.UpdateSiteConfig(st.ID, next.NginxConf, next.ApacheConf)
	}
	if next.Options.ComposerRoot != st.Options.ComposerRoot || next.Options.LaravelRoot != st.Options.LaravelRoot {
		_ = s.restoreSiteOptions(st.ID, &next.Options)
	}
	if g, err := s.Store.GetSiteGit(st.ID); err == nil && g != nil && strings.HasPrefix(strings.ReplaceAll(g.Path, "\\", "/"), "/") {
		g.Path = validate.Rehome(s.Cfg.HomeRoot, st.Username, username, g.Path)
		_ = s.Store.UpsertSiteGit(g)
	}
	st, _ = s.Store.GetSite(st.ID)
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) listDatabases(w http.ResponseWriter, r *http.Request) {
	list, err := s.Store.ListDatabases()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	if !isAdmin(currentUser(r)) {
		name := currentUser(r).Username
		filtered := list[:0]
		for _, d := range list {
			if d.Username == name {
				filtered = append(filtered, d)
			}
		}
		list = filtered
		if list == nil {
			list = []store.Database{}
		}
	}
	if sizes, err := s.Agent.DBSizes(); err == nil {
		for i := range list {
			list[i].Size = sizes[list[i].DBName]
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) suggestDatabase(w http.ResponseWriter, r *http.Request) {
	suf, err := secret.RandomIdent(6)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	pw, err := secret.RandomPassword(16)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	user := strings.TrimSpace(r.URL.Query().Get("username"))
	out := map[string]any{"suffix": suf, "password": pw}
	if user != "" {
		out["dbName"] = user + "_" + suf
		out["dbUser"] = user + "_" + suf
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) createDatabase(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Username string   `json:"username"`
		DBName   string   `json:"dbName"`
		DBUser   string   `json:"dbUser"`
		Password string   `json:"password"`
		Access   string   `json:"access"`
		Hosts    []string `json:"hosts"`
	}
	if !decode(w, r, &body) {
		return
	}
	nameSuf := strings.TrimSpace(body.DBName)
	userSuf := strings.TrimSpace(body.DBUser)
	if nameSuf == "" {
		suf, err := secret.RandomIdent(6)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err)
			return
		}
		nameSuf = suf
	}
	if userSuf == "" {
		userSuf = nameSuf
	}
	if err := validate.DBIdent(nameSuf); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := validate.DBIdent(userSuf); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if strings.TrimSpace(body.Password) == "" {
		pw, err := secret.RandomPassword(16)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err)
			return
		}
		body.Password = pw
	}
	if !auth.ValidPassword(body.Password) {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("password must be at least 8 characters"))
		return
	}
	acc, ok := s.accountOrErr(w, r, body.Username)
	if !ok {
		return
	}
	engine, err := s.Agent.DBEngine()
	if err != nil || engine == "" {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("MySQL/MariaDB is not installed"))
		return
	}
	name := acc.Username + "_" + nameSuf
	user := acc.Username + "_" + userSuf
	stored, hosts, err := dbmgmt.ResolveAccess(body.Access, body.Hosts)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := s.Agent.DBCreate(rpc.DBCreateReq{DBName: name, DBUser: user, Password: body.Password, Engine: engine, Account: acc.Username, Hosts: hosts}); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	enc, err := s.encryptPassword(body.Password)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	db, err := s.Store.CreateDatabase(acc.ID, name, user, engine, enc)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := s.Store.SetDatabaseAccess(acc.ID, user, stored); err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	db.AccessHosts = stored
	db.Access, db.Hosts = dbmgmt.DescribeStored(stored)
	writeJSON(w, http.StatusOK, map[string]any{"database": db, "password": body.Password})
}

func (s *Server) deleteDatabase(w http.ResponseWriter, r *http.Request) {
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
	if err := s.Agent.DBDrop(rpc.DBDropReq{DBName: db.DBName, DBUser: db.DBUser, Engine: db.Engine, Hosts: dbmgmt.ExpandStored(db.AccessHosts)}); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	_ = s.Store.DeleteDatabase(id)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) showDatabasePassword(w http.ResponseWriter, r *http.Request) {
	db, ok := s.databaseForRequest(w, r)
	if !ok {
		return
	}
	if db.PasswordEnc == "" {
		writeErr(w, http.StatusNotFound, fmt.Errorf("password was not stored for this database"))
		return
	}
	pw, err := s.decryptPassword(db.PasswordEnc)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"password": pw})
}

func (s *Server) setDatabasePassword(w http.ResponseWriter, r *http.Request) {
	db, ok := s.databaseForRequest(w, r)
	if !ok {
		return
	}
	var body struct {
		Password string `json:"password"`
	}
	if !decode(w, r, &body) {
		return
	}
	pass := strings.TrimSpace(body.Password)
	if pass == "" {
		var err error
		pass, err = secret.RandomPassword(16)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err)
			return
		}
	}
	if !auth.ValidPassword(pass) {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("password must be at least 8 characters"))
		return
	}
	if err := s.Agent.DBPasswordDB(db.DBUser, pass, db.DBName, db.Username, dbmgmt.ExpandStored(db.AccessHosts)); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	enc, err := s.encryptPassword(pass)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	if err := s.Store.UpdateDatabasePassword(db.ID, enc); err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"password": pass})
}

func (s *Server) databaseForRequest(w http.ResponseWriter, r *http.Request) (*store.Database, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid id"))
		return nil, false
	}
	db, err := s.Store.GetDatabase(id)
	if err != nil {
		writeErr(w, http.StatusNotFound, fmt.Errorf("database not found"))
		return nil, false
	}
	if !s.allowAccount(w, r, db.Username) {
		return nil, false
	}
	return db, true
}

func (s *Server) dbEngine(w http.ResponseWriter, _ *http.Request) {
	engine, err := s.Agent.DBEngine()
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"engine": engine})
}

func (s *Server) dbConfig(w http.ResponseWriter, r *http.Request) {
	ram, _ := strconv.Atoi(r.URL.Query().Get("ramGB"))
	st, err := s.Agent.DBConfig(ram)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) setDBConfig(w http.ResponseWriter, r *http.Request) {
	var body rpc.DBConfigApply
	if !decode(w, r, &body) {
		return
	}
	st, err := s.Agent.SetDBConfig(body)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) secureHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "same-origin")
		next.ServeHTTP(w, r)
	})
}

func (s *Server) originCheck(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet || r.Method == http.MethodHead || r.Method == http.MethodOptions {
			next.ServeHTTP(w, r)
			return
		}
		if !strings.HasPrefix(r.URL.Path, "/api/") || strings.HasPrefix(r.URL.Path, "/api/hooks/") {
			next.ServeHTTP(w, r)
			return
		}
		origin := r.Header.Get("Origin")
		if origin == "" {
			next.ServeHTTP(w, r)
			return
		}
		u := origin
		host := r.Host
		if strings.Contains(u, "://") {
			u = u[strings.Index(u, "://")+3:]
		}
		if u != host {
			writeErr(w, http.StatusForbidden, fmt.Errorf("invalid origin"))
			return
		}
		next.ServeHTTP(w, r)
	})
}

func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	defer r.Body.Close()
	if err := json.NewDecoder(r.Body).Decode(v); err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid json"))
		return false
	}
	return true
}

func writeErr(w http.ResponseWriter, status int, err error) {
	writeJSON(w, status, map[string]string{"error": err.Error()})
}

// downloadAsNavigation is a browser click on the download link, not fetch().
// Fetch sends Sec-Fetch-Mode: cors. A link click sends navigate, or Accept: text/html.
func downloadAsNavigation(r *http.Request) bool {
	if r == nil {
		return false
	}
	switch r.Header.Get("Sec-Fetch-Mode") {
	case "navigate":
		return true
	case "cors", "no-cors", "same-origin", "websocket":
		return false
	}
	return strings.Contains(r.Header.Get("Accept"), "text/html")
}

// writeDownloadErr keeps a failed download on the file manager.
// A link click would otherwise replace the page with JSON. The page alerts and goes back.
// fetch() still receives JSON so image preview can show the message.
func writeDownloadErr(w http.ResponseWriter, r *http.Request, status int, err error) {
	if !downloadAsNavigation(r) {
		writeErr(w, status, err)
		return
	}
	if status == http.StatusUnauthorized {
		http.Redirect(w, r, "/login", http.StatusSeeOther)
		return
	}
	raw, mErr := json.Marshal(err.Error())
	if mErr != nil {
		raw = []byte(`"Download failed"`)
	}
	js := strings.ReplaceAll(string(raw), "<", `\u003c`)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_, _ = fmt.Fprintf(w, "<!doctype html><meta charset=\"utf-8\"><title>Download failed</title><p>%s</p><script>alert(%s);history.back();</script>", html.EscapeString(err.Error()), js)
}

func fileServer(r chi.Router, _ string, root fs.FS) {
	serve := func(w http.ResponseWriter, req *http.Request) {
		p := strings.TrimPrefix(req.URL.Path, "/")
		if p == "" {
			p = "index.html"
		}
		if serveWebFile(w, req, root, p) {
			return
		}
		if webAssetPath(p) {
			http.NotFound(w, req)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		http.ServeFileFS(w, req, root, "index.html")
	}
	r.Get("/*", serve)
	r.Head("/*", serve)
}

func serveWebFile(w http.ResponseWriter, req *http.Request, root fs.FS, p string) bool {
	f, err := root.Open(p)
	if err != nil {
		return false
	}
	defer f.Close()
	stat, err := f.Stat()
	if err != nil || stat.IsDir() {
		return false
	}
	if p == "index.html" {
		w.Header().Set("Cache-Control", "no-store")
	} else if strings.HasPrefix(p, "assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	}
	http.ServeFileFS(w, req, root, p)
	return true
}

func webAssetPath(p string) bool {
	if strings.HasPrefix(p, "assets/") {
		return true
	}
	switch strings.ToLower(path.Ext(p)) {
	case ".js", ".mjs", ".css", ".map", ".woff", ".woff2", ".ttf", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico":
		return true
	default:
		return false
	}
}

func ensureTLS(certFile, keyFile string) error {
	if _, err := os.Stat(certFile); err == nil {
		if _, err := os.Stat(keyFile); err == nil {
			return nil
		}
	}
	if err := os.MkdirAll(filepath.Dir(certFile), 0750); err != nil {
		return err
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(time.Now().UnixNano()),
		Subject:      pkix.Name{CommonName: "siroc"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(365 * 24 * time.Hour * 3),
		KeyUsage:     x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		DNSNames:     []string{"localhost"},
		IPAddresses:  []net.IP{net.ParseIP("127.0.0.1")},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		return err
	}
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	keyBytes, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		return err
	}
	keyPEM := pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyBytes})
	if err := os.WriteFile(certFile, certPEM, 0640); err != nil {
		return err
	}
	return os.WriteFile(keyFile, keyPEM, 0600)
}
