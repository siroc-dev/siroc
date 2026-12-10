package rpc

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type Client struct {
	http   *http.Client
	base   string
	socket string
}

func NewClient(socket string) *Client {
	t := &http.Transport{
		// Each call dials the socket itself. A reused connection stays
		// "open" after the agent restarts and the next POST fails immediately.
		DisableKeepAlives: true,
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			var d net.Dialer
			return d.DialContext(ctx, "unix", socket)
		},
	}
	return &Client{
		http:   &http.Client{Transport: t, Timeout: 15 * time.Minute},
		base:   "http://agent",
		socket: socket,
	}
}

// unreachable turns a transport failure into the reason the panel can show.
// The raw error leads with Post "http://agent/...", which hides the dial error.
func (c *Client) unreachable(err error) error {
	if err == nil {
		return nil
	}
	reason := err.Error()
	if i := strings.Index(reason, "\": "); i >= 0 {
		reason = reason[i+3:]
	}
	switch {
	case strings.Contains(reason, "connection refused"), strings.Contains(reason, "no such file"):
		return fmt.Errorf("agent unreachable: agent is not running (%s)", c.socket)
	case strings.Contains(reason, "permission denied"):
		return fmt.Errorf("agent unreachable: permission denied on %s", c.socket)
	case strings.Contains(reason, "deadline exceeded"), strings.Contains(reason, "Client.Timeout"):
		return fmt.Errorf("agent unreachable: timed out waiting for the agent")
	case strings.Contains(reason, "connection reset"), strings.Contains(reason, "broken pipe"), reason == "EOF" || strings.HasSuffix(reason, ": EOF"):
		return fmt.Errorf("agent unreachable: agent closed the connection")
	default:
		return fmt.Errorf("agent unreachable: %s", reason)
	}
}

func agentDialFailure(err error) bool {
	if err == nil {
		return false
	}
	msg := err.Error()
	return strings.Contains(msg, "agent is not running") || strings.Contains(msg, "connection refused") || strings.Contains(msg, "no such file")
}

// doLong is for uploads and downloads that can outlast the shared agent timeout.
func (c *Client) doLong(req *http.Request) (*http.Response, error) {
	client := *c.http
	client.Timeout = 0
	return client.Do(req)
}

func (c *Client) do(method, path string, in, out any) error {
	return c.doTimeout(0, method, path, in, out)
}

func (c *Client) doTimeout(timeout time.Duration, method, path string, in, out any) error {
	var body io.Reader
	if in != nil {
		b, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, c.base+path, body)
	if err != nil {
		return err
	}
	if in != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	httpClient := c.http
	if timeout > 0 {
		cp := *c.http
		cp.Timeout = timeout
		httpClient = &cp
	}
	res, err := httpClient.Do(req)
	if err != nil {
		return c.unreachable(err)
	}
	defer res.Body.Close()
	b, err := io.ReadAll(res.Body)
	if err != nil {
		return err
	}
	if res.StatusCode >= 400 {
		var eb ErrorBody
		if json.Unmarshal(b, &eb) == nil && eb.Error != "" {
			return fmt.Errorf("%s", eb.Error)
		}
		return fmt.Errorf("agent error (%d): %s", res.StatusCode, string(b))
	}
	if out == nil || len(b) == 0 {
		return nil
	}
	return json.Unmarshal(b, out)
}

func (c *Client) Health() (*HealthResp, error) {
	var h HealthResp
	err := c.do(http.MethodGet, "/health", nil, &h)
	return &h, err
}

func (c *Client) UserCreate(username, password string, ssh, ftp bool) (*UserResp, error) {
	var out UserResp
	err := c.do(http.MethodPost, "/users", UserCreateReq{Username: username, Password: password, SSH: ssh, FTP: ftp}, &out)
	return &out, err
}

func (c *Client) UserPassword(username, password string) error {
	return c.do(http.MethodPost, "/users/password", UserPasswordReq{Username: username, Password: password}, nil)
}

func (c *Client) UserEnsure(in UserEnsureReq) (*UserResp, error) {
	var out UserResp
	err := c.do(http.MethodPost, "/users/ensure", in, &out)
	return &out, err
}

func (c *Client) UserAccess(username string, ssh, ftp bool) error {
	return c.do(http.MethodPost, "/users/access", UserAccessReq{Username: username, SSH: ssh, FTP: ftp}, nil)
}

func (c *Client) FTPCreate(in FTPCreateReq) (*FTPUserResp, error) {
	var out FTPUserResp
	err := c.do(http.MethodPost, "/ftp", in, &out)
	return &out, err
}

func (c *Client) FTPPassword(login, password string) error {
	return c.do(http.MethodPost, "/ftp/password", FTPActionReq{Login: login, Password: password}, nil)
}

func (c *Client) FTPDelete(login string) error {
	return c.do(http.MethodPost, "/ftp/delete", FTPActionReq{Login: login}, nil)
}

func (c *Client) UserList() ([]UserResp, error) {
	var out []UserResp
	err := c.do(http.MethodGet, "/users", nil, &out)
	return out, err
}

func (c *Client) UserSuspend(username string, suspend bool) error {
	path := "/users/suspend"
	if !suspend {
		path = "/users/unsuspend"
	}
	return c.do(http.MethodPost, path, UserActionReq{Username: username}, nil)
}

func (c *Client) UserDelete(username string) error {
	return c.do(http.MethodPost, "/users/delete", UserActionReq{Username: username}, nil)
}

func (c *Client) UserCLI(in UserCLIReq) error {
	return c.do(http.MethodPost, "/users/cli", in, nil)
}

func fileBody(username, path string, root bool, roots []string) FileReq {
	return FileReq{Username: username, Path: path, Root: root, Roots: roots}
}

func (c *Client) FileList(username, path string, root bool, roots ...string) (*FileListResp, error) {
	var out FileListResp
	err := c.do(http.MethodPost, "/files/list", fileBody(username, path, root, roots), &out)
	return &out, err
}

func (c *Client) FileDirSizes(username, path, name string, root bool, roots ...string) (*FileListResp, error) {
	var out FileListResp
	req := fileBody(username, path, root, roots)
	req.Name = name
	err := c.do(http.MethodPost, "/files/sizes", req, &out)
	return &out, err
}

func (c *Client) FileRead(username, path string, root bool, roots ...string) (*FileContentResp, error) {
	var out FileContentResp
	err := c.do(http.MethodPost, "/files/read", fileBody(username, path, root, roots), &out)
	return &out, err
}

func (c *Client) FileWrite(username, path, content string, root bool, roots ...string) error {
	req := fileBody(username, path, root, roots)
	req.Content = content
	return c.do(http.MethodPost, "/files/write", req, nil)
}

func (c *Client) FileMkdir(username, path string, root bool, roots ...string) error {
	return c.do(http.MethodPost, "/files/mkdir", fileBody(username, path, root, roots), nil)
}

func (c *Client) FileDelete(username, path string, root bool, roots ...string) error {
	return c.do(http.MethodPost, "/files/delete", fileBody(username, path, root, roots), nil)
}

func (c *Client) FileTrash(username string, root bool, roots ...string) (*TrashListResp, error) {
	var out TrashListResp
	err := c.do(http.MethodPost, "/files/trash", fileBody(username, "", root, roots), &out)
	return &out, err
}

func (c *Client) FileTrashRestore(username, id string, root bool, roots ...string) (*FileOpResp, error) {
	var out FileOpResp
	req := fileBody(username, id, root, roots)
	err := c.do(http.MethodPost, "/files/trash/restore", req, &out)
	return &out, err
}

func (c *Client) FileTrashDelete(username, id string, root bool, roots ...string) error {
	return c.do(http.MethodPost, "/files/trash/delete", fileBody(username, id, root, roots), nil)
}

func (c *Client) FileTrashEmpty(username string, root bool, roots ...string) error {
	return c.do(http.MethodPost, "/files/trash/empty", fileBody(username, "", root, roots), nil)
}

func (c *Client) FileRename(username, path, dest string, root bool, roots ...string) error {
	req := fileBody(username, path, root, roots)
	req.Dest = dest
	return c.do(http.MethodPost, "/files/rename", req, nil)
}

func (c *Client) FileChmod(username, path, mode string, root bool, roots ...string) error {
	req := fileBody(username, path, root, roots)
	req.Mode = mode
	return c.do(http.MethodPost, "/files/chmod", req, nil)
}

func (c *Client) FileCopy(username, path, dest string, root bool, roots ...string) error {
	req := fileBody(username, path, root, roots)
	req.Dest = dest
	return c.do(http.MethodPost, "/files/copy", req, nil)
}

func (c *Client) FileExtract(username, path string, root bool, roots ...string) (*FileOpResp, error) {
	var out FileOpResp
	err := c.do(http.MethodPost, "/files/extract", fileBody(username, path, root, roots), &out)
	return &out, err
}

func (c *Client) FileArchive(username, path string, root bool, roots ...string) (*FileOpResp, error) {
	var out FileOpResp
	err := c.do(http.MethodPost, "/files/archive", fileBody(username, path, root, roots), &out)
	return &out, err
}

func (c *Client) FileDownload(username, path string, root bool, roots ...string) (*http.Response, error) {
	q := url.Values{}
	q.Set("username", username)
	q.Set("path", path)
	if root {
		q.Set("root", "1")
	}
	for _, rootPath := range roots {
		if rootPath != "" {
			q.Add("roots", rootPath)
		}
	}
	req, err := http.NewRequest(http.MethodGet, c.base+"/files/download?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	res, err := c.doLong(req)
	if err != nil {
		return nil, c.unreachable(err)
	}
	if res.StatusCode >= 400 {
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		var eb ErrorBody
		if json.Unmarshal(b, &eb) == nil && eb.Error != "" {
			return nil, fmt.Errorf("%s", eb.Error)
		}
		return nil, fmt.Errorf("agent error (%d): %s", res.StatusCode, string(b))
	}
	return res, nil
}

func (c *Client) FileLSPStatus(lang string) (bool, error) {
	var out struct {
		OK bool `json:"ok"`
	}
	err := c.do(http.MethodGet, "/files/lsp-status?lang="+url.QueryEscape(lang), nil, &out)
	return out.OK, err
}

func (c *Client) FileUpload(username, path, filename string, r io.Reader, root bool, roots ...string) error {
	pr, pw := io.Pipe()
	w := multipart.NewWriter(pw)
	errCh := make(chan error, 1)
	go func() {
		var err error
		defer func() {
			_ = w.Close()
			_ = pw.CloseWithError(err)
			errCh <- err
		}()
		if err = w.WriteField("username", username); err != nil {
			return
		}
		if err = w.WriteField("path", path); err != nil {
			return
		}
		if root {
			if err = w.WriteField("root", "1"); err != nil {
				return
			}
		}
		for _, rootPath := range roots {
			if rootPath == "" {
				continue
			}
			if err = w.WriteField("roots", rootPath); err != nil {
				return
			}
		}
		part, e := w.CreateFormFile("file", filename)
		if e != nil {
			err = e
			return
		}
		_, err = io.Copy(part, r)
	}()
	req, err := http.NewRequest(http.MethodPost, c.base+"/files/upload", pr)
	if err != nil {
		_ = pw.Close()
		return err
	}
	req.Header.Set("Content-Type", w.FormDataContentType())
	res, err := c.doLong(req)
	copyErr := <-errCh
	if err != nil {
		return c.unreachable(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	if copyErr != nil {
		return copyErr
	}
	if res.StatusCode >= 400 {
		var eb ErrorBody
		if json.Unmarshal(b, &eb) == nil && eb.Error != "" {
			return fmt.Errorf("%s", eb.Error)
		}
		return fmt.Errorf("agent error (%d): %s", res.StatusCode, string(b))
	}
	return nil
}

func (c *Client) ServiceUsage(units []string) (map[string]ServiceUsage, error) {
	var out []ServiceUsage
	err := c.do(http.MethodPost, "/software/service-usage", ServiceUsageReq{Units: units}, &out)
	if err != nil {
		return nil, err
	}
	got := map[string]ServiceUsage{}
	for _, row := range out {
		if row.Unit != "" {
			got[row.Unit] = row
		}
	}
	return got, nil
}

func (c *Client) Packages() ([]PackageInfo, error) {
	var out []PackageInfo
	err := c.do(http.MethodGet, "/software", nil, &out)
	return out, err
}

func (c *Client) Install(name, version string) (*OKResp, error) {
	var out OKResp
	err := c.do(http.MethodPost, "/software/install", PkgInstallReq{Name: name, Version: version}, &out)
	return &out, err
}

func (c *Client) SetNginxVOD(on bool) error {
	return c.do(http.MethodPost, "/software/nginx-vod", NginxVODReq{Enabled: on}, nil)
}

func (c *Client) InstallLog(name string, offset int64) (*InstallLogResp, error) {
	var out InstallLogResp
	path := "/software/log?name=" + url.QueryEscape(name) + "&offset=" + fmt.Sprint(offset)
	err := c.do(http.MethodGet, path, nil, &out)
	return &out, err
}

func (c *Client) CleanTemp() (*CleanupResult, error) {
	var out CleanupResult
	err := c.do(http.MethodPost, "/cleanup/temp", nil, &out)
	return &out, err
}

func (c *Client) CleanLogs() (*CleanupResult, error) {
	var out CleanupResult
	err := c.do(http.MethodPost, "/cleanup/logs", nil, &out)
	return &out, err
}

func (c *Client) Service(name, action string) error {
	return c.do(http.MethodPost, "/software/service", ServiceReq{Name: name, Action: action}, nil)
}

func (c *Client) SiteWrite(in SiteWriteReq) error {
	return c.do(http.MethodPost, "/sites/write", in, nil)
}

func (c *Client) PurgeSiteCache(in CachePurgeReq) error {
	return c.do(http.MethodPost, "/sites/cache/purge", in, nil)
}

func (c *Client) SetDefaultSite(domain string) error {
	return c.do(http.MethodPost, "/sites/default", DefaultSiteReq{Domain: domain}, nil)
}

func (c *Client) SitesRebuild(sites []SiteWriteReq) (*SitesRebuildResp, error) {
	var out SitesRebuildResp
	err := c.do(http.MethodPost, "/sites/rebuild", SitesRebuildReq{Sites: sites}, &out)
	return &out, err
}

func (c *Client) SiteConfigRead(domain string) (*SiteConfigResp, error) {
	var out SiteConfigResp
	err := c.do(http.MethodPost, "/sites/config/read", SiteConfigReq{Domain: domain}, &out)
	return &out, err
}

func (c *Client) SiteConfigTest(in SiteConfigReq) (*SiteConfigResp, error) {
	var out SiteConfigResp
	err := c.do(http.MethodPost, "/sites/config/test", in, &out)
	return &out, err
}

func (c *Client) SiteConfigSave(in SiteConfigReq) (*SiteConfigResp, error) {
	var out SiteConfigResp
	err := c.do(http.MethodPost, "/sites/config/save", in, &out)
	return &out, err
}

func (c *Client) SiteSSL(in SiteSSLReq) (*SiteSSLResp, error) {
	var out SiteSSLResp
	err := c.do(http.MethodPost, "/sites/ssl", in, &out)
	return &out, err
}

func (c *Client) SiteSSLInfo(in SiteSSLInfoReq) (*CertInfo, error) {
	var out CertInfo
	err := c.do(http.MethodPost, "/sites/ssl/info", in, &out)
	return &out, err
}

func (c *Client) InstallCustomSSL(in SiteCustomSSLReq) (*CertInfo, error) {
	var out CertInfo
	err := c.do(http.MethodPost, "/sites/ssl/custom", in, &out)
	return &out, err
}

func (c *Client) RegisterLEAccount(in LEAccountReq) (*LEAccountResp, error) {
	var out LEAccountResp
	err := c.do(http.MethodPost, "/ssl/letsencrypt/account", in, &out)
	return &out, err
}

func (c *Client) PanelCertStatus(in PanelCertReq) (*PanelCertStatus, error) {
	var out PanelCertStatus
	err := c.do(http.MethodPost, "/panel/certificate/status", in, &out)
	return &out, err
}

func (c *Client) IssuePanelCert(in PanelCertReq) (*PanelCertStatus, error) {
	var out PanelCertStatus
	err := c.do(http.MethodPost, "/panel/certificate/issue", in, &out)
	return &out, err
}

func (c *Client) LEAccountStatus(in LEAccountReq) (*LEAccountResp, error) {
	var out LEAccountResp
	err := c.do(http.MethodPost, "/ssl/letsencrypt/account/status", in, &out)
	return &out, err
}

func (c *Client) SiteApp(in SiteAppReq) (*SiteAppResp, error) {
	var out SiteAppResp
	err := c.do(http.MethodPost, "/sites/app", in, &out)
	return &out, err
}

func (c *Client) SiteDelete(username, domain string) error {
	return c.do(http.MethodPost, "/sites/delete", SiteDeleteReq{Username: username, Domain: domain}, nil)
}

func (c *Client) SiteRename(in SiteRenameReq) error {
	return c.do(http.MethodPost, "/sites/rename", in, nil)
}

func (c *Client) SiteMove(in SiteMoveReq) error {
	return c.do(http.MethodPost, "/sites/move", in, nil)
}

func (c *Client) GitKey(username string) (*GitKeyResp, error) {
	var out GitKeyResp
	err := c.do(http.MethodPost, "/git/key", GitKeyReq{Username: username}, &out)
	return &out, err
}

func (c *Client) GitDeploy(in GitDeployReq) (*GitDeployResp, error) {
	var out GitDeployResp
	err := c.do(http.MethodPost, "/git/deploy", in, &out)
	return &out, err
}

func (c *Client) GitHead(username, path string) (*GitCommit, error) {
	var out GitCommit
	err := c.do(http.MethodPost, "/git/head", GitHeadReq{Username: username, Path: path}, &out)
	return &out, err
}

func (c *Client) GitBranches(username, repo string) (*GitBranchesResp, error) {
	var out GitBranchesResp
	err := c.do(http.MethodPost, "/git/branches", GitBranchesReq{Username: username, Repo: repo}, &out)
	return &out, err
}

func (c *Client) SiteRuntime(in SiteRuntimeReq) (*SiteRuntimeResp, error) {
	var out SiteRuntimeResp
	err := c.do(http.MethodPost, "/sites/runtime", in, &out)
	return &out, err
}

func (c *Client) PanelUpdateStatus() (*PanelUpdateStatus, error) {
	var out PanelUpdateStatus
	err := c.do(http.MethodGet, "/update/status", nil, &out)
	return &out, err
}

func (c *Client) PanelUpdate(in PanelUpdateReq) (*PanelUpdateStatus, error) {
	var out PanelUpdateStatus
	err := c.do(http.MethodPost, "/update", in, &out)
	return &out, err
}

func (c *Client) OSUpdates() (*OSUpdateStatus, error) {
	var out OSUpdateStatus
	err := c.do(http.MethodGet, "/os/updates", nil, &out)
	return &out, err
}

func (c *Client) OSUpdate(action string) (*OSUpdateStatus, error) {
	var out OSUpdateStatus
	err := c.do(http.MethodPost, "/os/updates", OSUpdateReq{Action: action}, &out)
	return &out, err
}

func (c *Client) SetCLI(name, version string) error {
	return c.do(http.MethodPost, "/software/cli", CLISetReq{Name: name, Version: version}, nil)
}

func (c *Client) PHPVersions() ([]string, error) {
	var out []string
	err := c.do(http.MethodGet, "/software/php-versions", nil, &out)
	return out, err
}

func (c *Client) PHPExtensions(version string) (*PHPExtListResp, error) {
	var out PHPExtListResp
	err := c.do(http.MethodGet, "/php/extensions?version="+url.QueryEscape(version), nil, &out)
	return &out, err
}

func (c *Client) PHPUserApply(in PHPUserApplyReq) error {
	return c.do(http.MethodPost, "/php/apply", in, nil)
}

func (c *Client) DBCreate(in DBCreateReq) error {
	return c.do(http.MethodPost, "/db/create", in, nil)
}

func (c *Client) DBDrop(in DBDropReq) error {
	return c.do(http.MethodPost, "/db/drop", in, nil)
}

func (c *Client) DBEngine() (string, error) {
	var out OKResp
	err := c.do(http.MethodGet, "/db/engine", nil, &out)
	return out.Message, err
}

func (c *Client) DBConfig(ramGB int) (*DBConfig, error) {
	var out DBConfig
	path := "/db/config"
	if ramGB > 0 {
		path = fmt.Sprintf("/db/config?ramGB=%d", ramGB)
	}
	err := c.do(http.MethodGet, path, nil, &out)
	return &out, err
}

func (c *Client) SetDBConfig(in DBConfigApply) (*DBConfig, error) {
	var out DBConfig
	err := c.do(http.MethodPost, "/db/config", in, &out)
	return &out, err
}

func (c *Client) FirewallStatus() (*FirewallStatus, error) {
	var out FirewallStatus
	err := c.do(http.MethodGet, "/security/firewall", nil, &out)
	return &out, err
}

func (c *Client) FirewallEnable(enable bool) error {
	return c.do(http.MethodPost, "/security/firewall/enable", map[string]bool{"enable": enable}, nil)
}

func (c *Client) FirewallAdd(in FirewallRuleReq) error {
	return c.do(http.MethodPost, "/security/firewall/rules", in, nil)
}

func (c *Client) FirewallAddress(in FirewallAddressReq) error {
	return c.do(http.MethodPost, "/security/firewall/addresses", in, nil)
}

func (c *Client) FirewallDelete(id int) error {
	return c.do(http.MethodPost, "/security/firewall/delete", FirewallDeleteReq{ID: id}, nil)
}

func (c *Client) WAFStatus() (*WAFStatus, error) {
	var out WAFStatus
	err := c.do(http.MethodGet, "/security/waf", nil, &out)
	return &out, err
}

func (c *Client) WAFSetMode(mode string) error {
	return c.WAFApply(WAFModeReq{Mode: mode})
}

func (c *Client) WAFApply(in WAFModeReq) error {
	return c.do(http.MethodPost, "/security/waf", in, nil)
}

func (c *Client) WAFRules(q, pack string, pin []int) (*WAFRulesResp, error) {
	var out WAFRulesResp
	path := "/security/waf/rules?q=" + url.QueryEscape(q) + "&pack=" + url.QueryEscape(pack)
	if len(pin) > 0 {
		parts := make([]string, 0, len(pin))
		for _, id := range pin {
			if id >= 100 {
				parts = append(parts, fmt.Sprintf("%d", id))
			}
		}
		if len(parts) > 0 {
			path += "&pin=" + url.QueryEscape(strings.Join(parts, ","))
		}
	}
	err := c.do(http.MethodGet, path, nil, &out)
	return &out, err
}

func (c *Client) AVStatus() (*AVStatus, error) {
	var out AVStatus
	err := c.do(http.MethodGet, "/security/av", nil, &out)
	return &out, err
}

func (c *Client) AVUpdate() error {
	return c.do(http.MethodPost, "/security/av/update", nil, nil)
}

func (c *Client) AVScan(path string) (*AVScanResp, error) {
	var out AVScanResp
	err := c.do(http.MethodPost, "/security/av/scan", AVScanReq{Path: path}, &out)
	return &out, err
}

func (c *Client) AMWScan(path string) (*ScanResp, error) {
	var out ScanResp
	err := c.do(http.MethodPost, "/security/av/amwscan", AVScanReq{Path: path}, &out)
	return &out, err
}

func (c *Client) AMWScanJob() (*ScanResp, error) {
	var out ScanResp
	err := c.do(http.MethodGet, "/security/av/amwscan", nil, &out)
	return &out, err
}

func (c *Client) Redis() (*RedisSettings, error) {
	var out RedisSettings
	err := c.do(http.MethodGet, "/software/redis", nil, &out)
	return &out, err
}

func (c *Client) SetRedis(in RedisSettings) error {
	return c.do(http.MethodPost, "/software/redis", in, nil)
}

func (c *Client) SetRedisConf(conf string) error {
	return c.do(http.MethodPost, "/software/redis/conf", RedisConfApply{Conf: conf}, nil)
}

func (c *Client) UserRedis(username string) (*UserRedis, error) {
	var out UserRedis
	err := c.do(http.MethodPost, "/users/redis", UserRedisReq{Username: username}, &out)
	return &out, err
}

func (c *Client) ListUserRedis() ([]UserRedis, error) {
	var out []UserRedis
	err := c.do(http.MethodGet, "/users/redis", nil, &out)
	if out == nil {
		out = []UserRedis{}
	}
	return out, err
}

func (c *Client) SetUserRedis(in UserRedisReq) (*UserRedis, error) {
	var out UserRedis
	err := c.do(http.MethodPost, "/users/redis/set", in, &out)
	return &out, err
}

func (c *Client) DropUserRedis(username string) error {
	off := false
	_, err := c.SetUserRedis(UserRedisReq{Username: username, Enabled: &off})
	return err
}

func (c *Client) Scanners() (*ScannersStatus, error) {
	var out ScannersStatus
	err := c.do(http.MethodGet, "/security/scanners", nil, &out)
	return &out, err
}

func (c *Client) RunScan(in ScanReq) (*ScanResp, error) {
	var out ScanResp
	err := c.do(http.MethodPost, "/security/scan", in, &out)
	return &out, err
}

func (c *Client) ScanLogs() ([]ScanResp, error) {
	var out []ScanResp
	err := c.do(http.MethodGet, "/security/scan/logs", nil, &out)
	if out == nil {
		out = []ScanResp{}
	}
	return out, err
}

func (c *Client) ScanLog(id string) (*ScanResp, error) {
	var out ScanResp
	err := c.do(http.MethodGet, "/security/scan/log?id="+url.QueryEscape(id), nil, &out)
	return &out, err
}

func (c *Client) ScanReport(id string) (string, []byte, error) {
	req, err := http.NewRequest(http.MethodGet, c.base+"/security/scan/report?id="+url.QueryEscape(id), nil)
	if err != nil {
		return "", nil, err
	}
	res, err := c.http.Do(req)
	if err != nil {
		return "", nil, c.unreachable(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		var eb ErrorBody
		if json.Unmarshal(b, &eb) == nil && eb.Error != "" {
			return "", nil, fmt.Errorf("%s", eb.Error)
		}
		return "", nil, fmt.Errorf("agent error (%d): %s", res.StatusCode, string(b))
	}
	ctype := res.Header.Get("Content-Type")
	if ctype == "" {
		ctype = "text/plain; charset=utf-8"
	}
	return ctype, b, nil
}

func (c *Client) SystemStats() (*SystemStats, error) {
	var out SystemStats
	err := c.do(http.MethodGet, "/system/stats", nil, &out)
	return &out, err
}

func (c *Client) SiteDisk(in SiteDiskReq) (map[string]uint64, error) {
	var out map[string]uint64
	err := c.do(http.MethodPost, "/system/site-disk", in, &out)
	if out == nil {
		out = map[string]uint64{}
	}
	return out, err
}

func (c *Client) ApacheStatus() (*ApacheStatus, error) {
	var out ApacheStatus
	err := c.do(http.MethodGet, "/apache/status", nil, &out)
	return &out, err
}

func (c *Client) NginxStatus() (*NginxStatus, error) {
	var out NginxStatus
	err := c.do(http.MethodGet, "/nginx/status", nil, &out)
	return &out, err
}

func (c *Client) WebOptimize(ramGB int) (*WebOptimize, error) {
	var out WebOptimize
	path := "/webserver/optimize"
	if ramGB > 0 {
		path = fmt.Sprintf("/webserver/optimize?ramGB=%d", ramGB)
	}
	err := c.do(http.MethodGet, path, nil, &out)
	return &out, err
}

func (c *Client) SetWebOptimize(in WebOptimizeApply) (*WebOptimize, error) {
	var out WebOptimize
	err := c.do(http.MethodPost, "/webserver/optimize", in, &out)
	return &out, err
}

func (c *Client) PHPFPMStatus() (*PHPFPMStatus, error) {
	var out PHPFPMStatus
	err := c.do(http.MethodGet, "/php-fpm/status", nil, &out)
	return &out, err
}

func (c *Client) DBStatus(engine string) (*DBStatus, error) {
	var out DBStatus
	err := c.do(http.MethodGet, "/"+engine+"/status", nil, &out)
	return &out, err
}

func (c *Client) RedisStatus() (*RedisStatus, error) {
	var out RedisStatus
	err := c.do(http.MethodGet, "/redis/status", nil, &out)
	return &out, err
}

func (c *Client) RedisStart() error {
	return c.do(http.MethodPost, "/redis/start", nil, nil)
}

func (c *Client) DatabasesMonitor() (*DatabasesMonitor, error) {
	var out DatabasesMonitor
	err := c.do(http.MethodGet, "/databases/monitor", nil, &out)
	return &out, err
}

func (c *Client) LogStatus() (*LogStatus, error) {
	var out LogStatus
	err := c.do(http.MethodGet, "/logs/status", nil, &out)
	return &out, err
}

func (c *Client) LogRetention(days int) (*LogStatus, error) {
	var out LogStatus
	err := c.do(http.MethodPost, "/logs/retention", LogRetentionReq{Days: days}, &out)
	return &out, err
}

func (c *Client) CloudflareRefresh() (*LogStatus, error) {
	var out LogStatus
	err := c.do(http.MethodPost, "/logs/cloudflare", nil, &out)
	return &out, err
}

func (c *Client) GoAccessInfo(domain string, refresh bool) (*GoAccessInfo, error) {
	var out GoAccessInfo
	err := c.do(http.MethodPost, "/logs/goaccess", GoAccessReq{Domain: domain, Refresh: refresh}, &out)
	return &out, err
}

func (c *Client) SiteLogs(in SiteLogReq) (*SiteLogsResp, error) {
	var out SiteLogsResp
	err := c.do(http.MethodPost, "/logs/site", in, &out)
	return &out, err
}

func (c *Client) ClearSiteLogs(in SiteLogReq) (*SiteLogsResp, error) {
	var out SiteLogsResp
	err := c.do(http.MethodPost, "/logs/site/clear", in, &out)
	return &out, err
}

func (c *Client) SystemLogs(id, group string) (*SystemLogResp, error) {
	var out SystemLogResp
	q := url.Values{}
	if id != "" {
		q.Set("id", id)
	}
	if group != "" {
		q.Set("group", group)
	}
	path := "/logs/system"
	if enc := q.Encode(); enc != "" {
		path += "?" + enc
	}
	err := c.do(http.MethodGet, path, nil, &out)
	return &out, err
}

func (c *Client) GoAccessHTML(domain string, refresh bool) ([]byte, error) {
	q := "/logs/goaccess.html?domain=" + url.QueryEscape(domain)
	if refresh {
		q += "&refresh=1"
	}
	return c.doBytes(http.MethodGet, q)
}

func (c *Client) FileFetch(in FileReq) (*FileOpResp, error) {
	var out FileOpResp
	err := c.do(http.MethodPost, "/files/fetch", in, &out)
	return &out, err
}

func (c *Client) FileSearch(in FileReq) (*FileSearchResp, error) {
	var out FileSearchResp
	err := c.do(http.MethodPost, "/files/search", in, &out)
	return &out, err
}

func (c *Client) Sysops(in SysopsReq) (*SysopsStatus, error) {
	var out SysopsStatus
	err := c.do(http.MethodPost, "/sysops", in, &out)
	return &out, err
}

func (c *Client) Hosts() (*HostsResp, error) {
	var out HostsResp
	err := c.do(http.MethodGet, "/sysops/hosts", nil, &out)
	return &out, err
}

func (c *Client) HostCreate(in HostsReq) (*HostsResp, error) {
	var out HostsResp
	err := c.do(http.MethodPost, "/sysops/hosts", in, &out)
	return &out, err
}

func (c *Client) HostUpdate(id int, in HostsReq) (*HostsResp, error) {
	var out HostsResp
	err := c.do(http.MethodPut, fmt.Sprintf("/sysops/hosts/%d", id), in, &out)
	return &out, err
}

func (c *Client) HostDelete(id int) (*HostsResp, error) {
	var out HostsResp
	err := c.do(http.MethodDelete, fmt.Sprintf("/sysops/hosts/%d", id), nil, &out)
	return &out, err
}

func (c *Client) NFS() (*NFSStatus, error) {
	var out NFSStatus
	err := c.do(http.MethodGet, "/sysops/nfs", nil, &out)
	return &out, err
}

func (c *Client) NFSInstall() (*NFSStatus, error) {
	var out NFSStatus
	err := c.do(http.MethodPost, "/sysops/nfs/install", map[string]bool{"install": true}, &out)
	return &out, err
}

func (c *Client) NFSService(action string) (*NFSStatus, error) {
	var out NFSStatus
	err := c.do(http.MethodPost, "/sysops/nfs/service", map[string]string{"action": action}, &out)
	return &out, err
}

func (c *Client) NFSExportCreate(in NFSExportReq) (*NFSStatus, error) {
	var out NFSStatus
	err := c.do(http.MethodPost, "/sysops/nfs/exports", in, &out)
	return &out, err
}

func (c *Client) NFSExportUpdate(id int, in NFSExportReq) (*NFSStatus, error) {
	var out NFSStatus
	err := c.do(http.MethodPut, fmt.Sprintf("/sysops/nfs/exports/%d", id), in, &out)
	return &out, err
}

func (c *Client) NFSExportDelete(id int) (*NFSStatus, error) {
	var out NFSStatus
	err := c.do(http.MethodDelete, fmt.Sprintf("/sysops/nfs/exports/%d", id), nil, &out)
	return &out, err
}

func (c *Client) NFSMountCreate(in NFSMountReq) (*NFSStatus, error) {
	var out NFSStatus
	err := c.do(http.MethodPost, "/sysops/nfs/mounts", in, &out)
	return &out, err
}

func (c *Client) NFSMountUpdate(id int, in NFSMountReq) (*NFSStatus, error) {
	var out NFSStatus
	err := c.do(http.MethodPut, fmt.Sprintf("/sysops/nfs/mounts/%d", id), in, &out)
	return &out, err
}

func (c *Client) NFSMountDelete(id int) (*NFSStatus, error) {
	var out NFSStatus
	err := c.do(http.MethodDelete, fmt.Sprintf("/sysops/nfs/mounts/%d", id), nil, &out)
	return &out, err
}

func (c *Client) NFSMountAct(id int, action string) (*NFSStatus, error) {
	var out NFSStatus
	err := c.do(http.MethodPost, fmt.Sprintf("/sysops/nfs/mounts/%d/%s", id, action), map[string]bool{"ok": true}, &out)
	return &out, err
}

func (c *Client) Supervisor() (*SupervisorStatus, error) {
	var out SupervisorStatus
	err := c.do(http.MethodGet, "/supervisor", nil, &out)
	return &out, err
}

func (c *Client) SupervisorInstall() (*SupervisorStatus, error) {
	var out SupervisorStatus
	err := c.do(http.MethodPost, "/supervisor/install", map[string]bool{"ok": true}, &out)
	return &out, err
}

func (c *Client) SupervisorService(action string) (*SupervisorStatus, error) {
	var out SupervisorStatus
	err := c.do(http.MethodPost, "/supervisor/service", map[string]string{"action": action}, &out)
	return &out, err
}

func (c *Client) SupervisorReload() (*SupervisorStatus, error) {
	var out SupervisorStatus
	err := c.do(http.MethodPost, "/supervisor/reload", map[string]bool{"ok": true}, &out)
	return &out, err
}

func (c *Client) SupervisorCreate(req SupervisorProgramReq) (*SupervisorStatus, error) {
	var out SupervisorStatus
	err := c.do(http.MethodPost, "/supervisor/programs", req, &out)
	return &out, err
}

func (c *Client) SupervisorUpdate(name string, req SupervisorProgramReq) (*SupervisorStatus, error) {
	var out SupervisorStatus
	err := c.do(http.MethodPut, "/supervisor/programs/"+url.PathEscape(name), req, &out)
	return &out, err
}

func (c *Client) SupervisorDelete(name string) (*SupervisorStatus, error) {
	var out SupervisorStatus
	err := c.do(http.MethodDelete, "/supervisor/programs/"+url.PathEscape(name), nil, &out)
	return &out, err
}

func (c *Client) SupervisorCtl(name, action string) (*SupervisorStatus, error) {
	var out SupervisorStatus
	err := c.do(http.MethodPost, "/supervisor/programs/"+url.PathEscape(name)+"/"+action, map[string]bool{"ok": true}, &out)
	return &out, err
}

func (c *Client) SupervisorLog(name string) (string, error) {
	var out struct {
		Text string `json:"text"`
	}
	err := c.do(http.MethodGet, "/supervisor/programs/"+url.PathEscape(name)+"/log", nil, &out)
	return out.Text, err
}

func (c *Client) RAID() (*RAIDStatus, error) {
	var out RAIDStatus
	err := c.do(http.MethodGet, "/sysops/raid", nil, &out)
	return &out, err
}

func (c *Client) RAIDInstall() (*RAIDStatus, error) {
	var out RAIDStatus
	err := c.do(http.MethodPost, "/sysops/raid/install", map[string]bool{"install": true}, &out)
	return &out, err
}

func (c *Client) RAIDCreate(in RAIDCreateReq) (*RAIDStatus, error) {
	var out RAIDStatus
	err := c.do(http.MethodPost, "/sysops/raid", in, &out)
	return &out, err
}

func (c *Client) Disk() (*DiskAnalysis, error) {
	var out DiskAnalysis
	err := c.do(http.MethodGet, "/sysops/disk", nil, &out)
	return &out, err
}

func (c *Client) QuotaGet(username string) (*QuotaInfo, error) {
	var out QuotaInfo
	err := c.do(http.MethodPost, "/users/quota", QuotaReq{Username: username}, &out)
	return &out, err
}

func (c *Client) QuotaSet(username string, limitMB int64) (*QuotaInfo, error) {
	var out QuotaInfo
	err := c.do(http.MethodPost, "/users/quota/set", QuotaReq{Username: username, LimitMB: limitMB}, &out)
	return &out, err
}

func (c *Client) RcloneStatus() (*RcloneStatus, error) {
	var out RcloneStatus
	err := c.do(http.MethodGet, "/rclone", nil, &out)
	return &out, err
}

func (c *Client) RcloneCreate(in RcloneRemoteReq) error {
	return c.do(http.MethodPost, "/rclone/remotes", in, nil)
}

func (c *Client) RcloneUpdate(in RcloneRemoteReq) error {
	return c.do(http.MethodPost, "/rclone/remotes/update", in, nil)
}

func (c *Client) RcloneDelete(name string) error {
	return c.do(http.MethodPost, "/rclone/remotes/delete", RcloneRemoteReq{Name: name}, nil)
}

func (c *Client) SiteBandwidth(domains []string) (*BandwidthResp, error) {
	var out BandwidthResp
	err := c.do(http.MethodPost, "/sites/bandwidth", BandwidthReq{Domains: domains}, &out)
	return &out, err
}

func (c *Client) RcloneList(in RcloneListReq) (*RcloneListResp, error) {
	var out RcloneListResp
	err := c.do(http.MethodPost, "/rclone/list", in, &out)
	return &out, err
}

func (c *Client) RcloneRun(in RcloneRunReq) (*RcloneRunResp, error) {
	var out RcloneRunResp
	err := c.do(http.MethodPost, "/rclone/run", in, &out)
	return &out, err
}

func (c *Client) RcloneJob() (*RcloneRunResp, error) {
	var out RcloneRunResp
	err := c.do(http.MethodGet, "/rclone/run", nil, &out)
	return &out, err
}

func (c *Client) RcloneCancel() (*RcloneRunResp, error) {
	var out RcloneRunResp
	err := c.do(http.MethodPost, "/rclone/run/cancel", nil, &out)
	return &out, err
}

func (c *Client) BackupRun(in BackupReq) (*BackupResp, error) {
	var out BackupResp
	var err error
	// A restart removes the socket before the new process listens again.
	// The backup has not started until the agent accepts the request.
	for attempt := 0; attempt < 5; attempt++ {
		if attempt > 0 {
			time.Sleep(time.Duration(attempt) * time.Second)
		}
		out = BackupResp{}
		err = c.doTimeout(6*time.Hour, http.MethodPost, "/backup/run", in, &out)
		if err == nil || !agentDialFailure(err) {
			break
		}
	}
	return &out, err
}

func (c *Client) BackupCancel(runID string) error {
	return c.do(http.MethodPost, "/backup/cancel", BackupCancelReq{RunID: runID}, nil)
}

func (c *Client) BackupUpload(filename string, r io.Reader) (*BackupResp, error) {
	pr, pw := io.Pipe()
	w := multipart.NewWriter(pw)
	errCh := make(chan error, 1)
	go func() {
		var err error
		defer func() {
			_ = w.Close()
			_ = pw.CloseWithError(err)
			errCh <- err
		}()
		part, e := w.CreateFormFile("file", filename)
		if e != nil {
			err = e
			return
		}
		_, err = io.Copy(part, r)
	}()
	req, err := http.NewRequest(http.MethodPost, c.base+"/backup/upload", pr)
	if err != nil {
		_ = pw.Close()
		return nil, err
	}
	req.Header.Set("Content-Type", w.FormDataContentType())
	res, err := c.doLong(req)
	copyErr := <-errCh
	if copyErr != nil && strings.Contains(copyErr.Error(), "request body too large") {
		if res != nil {
			res.Body.Close()
		}
		return nil, fmt.Errorf("upload too large (max 10GB)")
	}
	if err != nil {
		return nil, c.unreachable(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	if copyErr != nil {
		return nil, copyErr
	}
	if res.StatusCode >= 400 {
		var eb ErrorBody
		if json.Unmarshal(b, &eb) == nil && eb.Error != "" {
			return nil, fmt.Errorf("%s", eb.Error)
		}
		return nil, fmt.Errorf("agent error (%d): %s", res.StatusCode, string(b))
	}
	var out BackupResp
	if err := json.Unmarshal(b, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (c *Client) BackupCronInstall(body string) error {
	return c.do(http.MethodPost, "/backup/cron", BackupCronFile{Body: body}, nil)
}

func (c *Client) PMASignon(in PMASignonReq) (*PMASignonResp, error) {
	var out PMASignonResp
	err := c.do(http.MethodPost, "/pma/signon", in, &out)
	return &out, err
}

func (c *Client) PMAEnsure() error {
	return c.do(http.MethodPost, "/pma/ensure", map[string]any{}, nil)
}

func (c *Client) PMARoot() (*PMASignonResp, error) {
	var out PMASignonResp
	err := c.do(http.MethodPost, "/pma/root", map[string]any{}, &out)
	return &out, err
}

func (c *Client) DBSizes() (map[string]int64, error) {
	var out map[string]int64
	err := c.do(http.MethodGet, "/db/sizes", nil, &out)
	if out == nil {
		out = map[string]int64{}
	}
	return out, err
}

func (c *Client) DBExport(name, format string) (*http.Response, error) {
	q := url.Values{}
	q.Set("name", name)
	q.Set("format", format)
	req, err := http.NewRequest(http.MethodGet, c.base+"/db/export?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	res, err := c.http.Do(req)
	if err != nil {
		return nil, c.unreachable(err)
	}
	if res.StatusCode >= 400 {
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		var eb ErrorBody
		if json.Unmarshal(b, &eb) == nil && eb.Error != "" {
			return nil, fmt.Errorf("%s", eb.Error)
		}
		return nil, fmt.Errorf("agent error (%d): %s", res.StatusCode, string(b))
	}
	return res, nil
}

func (c *Client) DBImportLog(name string, offset int64) (*InstallLogResp, error) {
	var out InstallLogResp
	path := "/db/import-log?name=" + url.QueryEscape(name) + "&offset=" + fmt.Sprint(offset)
	err := c.do(http.MethodGet, path, nil, &out)
	return &out, err
}

func (c *Client) DBImport(name, user, password, filename string, r io.Reader) error {
	pr, pw := io.Pipe()
	w := multipart.NewWriter(pw)
	errCh := make(chan error, 1)
	go func() {
		var err error
		defer func() {
			_ = w.Close()
			_ = pw.CloseWithError(err)
			errCh <- err
		}()
		if err = w.WriteField("name", name); err != nil {
			return
		}
		if err = w.WriteField("user", user); err != nil {
			return
		}
		if err = w.WriteField("password", password); err != nil {
			return
		}
		part, e := w.CreateFormFile("file", filename)
		if e != nil {
			err = e
			return
		}
		_, err = io.Copy(part, r)
	}()
	req, err := http.NewRequest(http.MethodPost, c.base+"/db/import", pr)
	if err != nil {
		_ = pw.Close()
		return err
	}
	req.Header.Set("Content-Type", w.FormDataContentType())
	res, err := c.doLong(req)
	copyErr := <-errCh
	if err != nil {
		return c.unreachable(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	if copyErr != nil {
		return copyErr
	}
	if res.StatusCode >= 400 {
		var eb ErrorBody
		if json.Unmarshal(b, &eb) == nil && eb.Error != "" {
			return fmt.Errorf("%s", eb.Error)
		}
		return fmt.Errorf("agent error (%d): %s", res.StatusCode, string(b))
	}
	return nil
}

func (c *Client) DBPassword(user, password string) error {
	return c.DBPasswordDB(user, password, "", "", nil)
}

func (c *Client) DBPasswordDB(user, password, dbName, account string, hosts []string) error {
	return c.do(http.MethodPost, "/db/password", DBPasswordReq{DBUser: user, Password: password, DBName: dbName, Account: account, Hosts: hosts}, nil)
}

func (c *Client) DBCreatePriv(user, account string, enabled bool, hosts []string) error {
	return c.do(http.MethodPost, "/db/create-priv", DBCreatePrivReq{DBUser: user, Account: account, Enabled: enabled, Hosts: hosts}, nil)
}

func (c *Client) DBAccess(in DBAccessReq) error {
	return c.do(http.MethodPost, "/db/access", in, nil)
}

func (c *Client) DBGrant(user, dbName string, hosts []string) error {
	return c.do(http.MethodPost, "/db/grant", DBGrantReq{DBUser: user, DBName: dbName, Hosts: hosts}, nil)
}

func (c *Client) DBSync(accounts []DBSyncAccount) (*DBSyncResp, error) {
	var out DBSyncResp
	err := c.do(http.MethodPost, "/db/sync", DBSyncReq{Accounts: accounts}, &out)
	return &out, err
}

func (c *Client) DASize(req DASizeReq) (*DASizeList, error) {
	var out DASizeList
	err := c.doTimeout(2*time.Hour+5*time.Minute, http.MethodPost, "/migrate/directadmin/size", req, &out)
	return &out, err
}

func (c *Client) DADiscover(req DAConn) (*DAList, error) {
	var out DAList
	err := c.do(http.MethodPost, "/migrate/directadmin/list", req, &out)
	return &out, err
}

func (c *Client) DAStart(req DAStartReq) (*DAJob, error) {
	var out DAJob
	err := c.do(http.MethodPost, "/migrate/directadmin", req, &out)
	return &out, err
}

func (c *Client) DAJob() (*DAJob, error) {
	var out DAJob
	err := c.do(http.MethodGet, "/migrate/directadmin", nil, &out)
	return &out, err
}

func (c *Client) DAAck(req DAAck) (*DAJob, error) {
	var out DAJob
	err := c.do(http.MethodPost, "/migrate/directadmin/ack", req, &out)
	return &out, err
}

func (c *Client) doBytes(method, path string) ([]byte, error) {
	req, err := http.NewRequest(method, c.base+path, nil)
	if err != nil {
		return nil, err
	}
	res, err := c.http.Do(req)
	if err != nil {
		return nil, c.unreachable(err)
	}
	defer res.Body.Close()
	b, err := io.ReadAll(res.Body)
	if err != nil {
		return nil, err
	}
	if res.StatusCode >= 400 {
		var eb ErrorBody
		if json.Unmarshal(b, &eb) == nil && eb.Error != "" {
			return nil, fmt.Errorf("%s", eb.Error)
		}
		return nil, fmt.Errorf("agent error (%d): %s", res.StatusCode, string(b))
	}
	return b, nil
}
