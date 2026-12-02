package validate

import (
	"fmt"
	"net"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"unicode"

	"golang.org/x/net/idna"
)

var (
	userRe   = regexp.MustCompile(`^[a-z][a-z0-9_-]{2,31}$`)
	domainRe = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$`)
	dbRe     = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_]{2,63}$`)
	// access_log off is the only form a rewrite may use. A path would write
	// outside the site log the panel manages.
	accessLogOffRe = regexp.MustCompile(`access_log\s+off\b\s*;?`)
)

var reservedUsers = map[string]struct{}{
	"root": {}, "daemon": {}, "bin": {}, "sys": {}, "sync": {}, "games": {},
	"man": {}, "lp": {}, "mail": {}, "news": {}, "uucp": {}, "proxy": {},
	"www-data": {}, "backup": {}, "list": {}, "nobody": {}, "systemd-network": {},
	"systemd-resolve": {}, "messagebus": {}, "sshd": {}, "mysql": {}, "mariadb": {},
	"redis": {}, "nginx": {}, "apache": {}, "siroc": {}, "cpserver": {}, "admin": {},
	"ftp": {}, "vsftpd": {}, "ubuntu": {},
}

var ftpNameRe = regexp.MustCompile(`^[a-z][a-z0-9]{1,15}$`)

func FTPName(name string) error {
	if !ftpNameRe.MatchString(name) {
		return fmt.Errorf("ftp name must be 2-16 chars, start with a letter, and use a-z or digits")
	}
	return nil
}

// FTPHome is the directory an extra FTP login is jailed to.
// An empty path is the account home. A relative path stays inside that home.
// A path that starts with / may be on another disk.
func FTPHome(homeRoot, owner, raw string) (string, error) {
	if err := LinuxUser(owner); err != nil {
		return "", err
	}
	raw = strings.TrimSpace(strings.ReplaceAll(raw, "\\", "/"))
	root := path.Clean(strings.ReplaceAll(homeRoot, "\\", "/"))
	if !strings.HasPrefix(root, "/") || root == "/" {
		root = "/home"
	}
	own := path.Clean(root + "/" + owner)
	if raw == "" || raw == "." || raw == "/" {
		return own, nil
	}
	if strings.HasPrefix(raw, "/") {
		return DocRoot(homeRoot, owner, raw, "")
	}
	rel := path.Clean(raw)
	if rel == ".." || strings.HasPrefix(rel, "../") {
		return "", fmt.Errorf("invalid home path")
	}
	home := path.Clean(own + "/" + rel)
	if home != own && !strings.HasPrefix(home, own+"/") {
		return "", fmt.Errorf("ftp home must stay inside the account")
	}
	return home, nil
}

func FTPLogin(owner, name string) (string, error) {
	if err := LinuxUser(owner); err != nil {
		return "", err
	}
	if err := FTPName(name); err != nil {
		return "", err
	}
	login := owner + "_" + name
	if err := LinuxUser(login); err != nil {
		return "", fmt.Errorf("ftp login %q is invalid (too long?)", login)
	}
	return login, nil
}

func LinuxUser(name string) error {
	if !userRe.MatchString(name) {
		return fmt.Errorf("username must be 3-32 chars, start with a letter, and use a-z, 0-9, _ or -")
	}
	if _, ok := reservedUsers[name]; ok {
		return fmt.Errorf("username %q is reserved", name)
	}
	return nil
}

func Domain(name string) error {
	_, err := ASCIIHost(name)
	return err
}

// ASCIIHost converts an IDN to punycode and checks it is a DNS hostname.
func ASCIIHost(name string) (string, error) {
	n := strings.ToLower(strings.TrimSpace(name))
	n = strings.TrimSuffix(n, ".")
	if n == "localhost" {
		return n, nil
	}
	if n == "" || strings.Contains(n, "..") || strings.HasPrefix(n, "*.") {
		return "", fmt.Errorf("invalid domain")
	}
	ascii, err := idna.Lookup.ToASCII(n)
	if err != nil {
		return "", fmt.Errorf("invalid domain")
	}
	ascii = strings.ToLower(ascii)
	if !domainRe.MatchString(ascii) {
		return "", fmt.Errorf("invalid domain")
	}
	return ascii, nil
}

// ASCIIAlias accepts a hostname or a wildcard like *.example.com, including IDN.
func ASCIIAlias(name string) (string, error) {
	n := strings.ToLower(strings.TrimSpace(name))
	if strings.HasPrefix(n, "*.") {
		rest, err := ASCIIHost(n[2:])
		if err != nil {
			return "", err
		}
		return "*." + rest, nil
	}
	return ASCIIHost(n)
}

// DisplayDomain is the Unicode name for an IDN. ASCII names are unchanged.
func DisplayDomain(name string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		return ""
	}
	wild := strings.HasPrefix(strings.ToLower(name), "*.")
	host := name
	if wild {
		host = name[2:]
	}
	u, err := idna.Lookup.ToUnicode(host)
	if err != nil || u == "" {
		u = host
	}
	if wild {
		return "*." + u
	}
	return u
}

func WildcardAlias(name string) error {
	n := strings.ToLower(strings.TrimSpace(name))
	if !strings.HasPrefix(n, "*.") {
		return fmt.Errorf("invalid domain")
	}
	rest := strings.TrimPrefix(n, "*.")
	if rest == "" || strings.Contains(rest, "*") {
		return fmt.Errorf("invalid domain")
	}
	return Domain(rest)
}

func DomainOrWildcardAlias(name string) error {
	n := strings.ToLower(strings.TrimSpace(name))
	if strings.HasPrefix(n, "*.") {
		return WildcardAlias(n)
	}
	return Domain(n)
}

// MaxDomainAliases is how many extra names one website can have.
const MaxDomainAliases = 500

// MaxCertbotNames is Let's Encrypt's limit for names on one certificate, including the primary domain.
const MaxCertbotNames = 100

// CertbotNames keeps the primary name and the earliest aliases that fit on one certificate.
// Wildcard aliases are omitted because this panel issues them separately from the HTTP challenge.
func CertbotNames(primary string, aliases []string) []string {
	out := make([]string, 0, MaxCertbotNames)
	if primary != "" {
		out = append(out, primary)
	}
	for _, a := range aliases {
		if strings.HasPrefix(a, "*.") {
			continue
		}
		if len(out) >= MaxCertbotNames {
			break
		}
		out = append(out, a)
	}
	return out
}

// CertbotSelection keeps the names the user chose for one certificate.
// An empty selection uses CertbotNames. The primary name is required.
// Wildcards and names that are not on the website are rejected.
func CertbotSelection(primary string, aliases, selected []string) ([]string, error) {
	primary, err := ASCIIHost(primary)
	if err != nil {
		return nil, err
	}
	if len(selected) == 0 {
		return CertbotNames(primary, aliases), nil
	}
	allowed := map[string]struct{}{primary: {}}
	for _, raw := range aliases {
		n, err := ASCIIAlias(raw)
		if err != nil || strings.HasPrefix(n, "*.") || n == primary {
			continue
		}
		allowed[n] = struct{}{}
	}
	seen := map[string]struct{}{}
	var extra []string
	includePrimary := false
	for _, raw := range selected {
		raw = strings.ToLower(strings.TrimSpace(raw))
		if raw == "" {
			continue
		}
		if strings.HasPrefix(raw, "*.") {
			return nil, fmt.Errorf("Let's Encrypt cannot include the wildcard %s on this certificate", raw)
		}
		n, err := ASCIIHost(raw)
		if err != nil {
			return nil, fmt.Errorf("%s is not a valid domain", strings.TrimSpace(raw))
		}
		if _, ok := allowed[n]; !ok {
			return nil, fmt.Errorf("%s is not on this website", n)
		}
		if _, ok := seen[n]; ok {
			continue
		}
		seen[n] = struct{}{}
		if n == primary {
			includePrimary = true
			continue
		}
		extra = append(extra, n)
	}
	if !includePrimary {
		return nil, fmt.Errorf("the certificate must include %s", primary)
	}
	names := append([]string{primary}, extra...)
	if len(names) > MaxCertbotNames {
		return nil, fmt.Errorf("a certificate can include %d names", MaxCertbotNames)
	}
	return names, nil
}

func DomainAliases(primary string, aliases []string) ([]string, error) {
	var err error
	primary, err = ASCIIHost(primary)
	if err != nil {
		return nil, err
	}
	seen := map[string]struct{}{primary: {}}
	var out []string
	for _, raw := range aliases {
		n := strings.ToLower(strings.TrimSpace(raw))
		if n == "" {
			continue
		}
		n, err = ASCIIAlias(n)
		if err != nil {
			return nil, fmt.Errorf("alias %q: %w", raw, err)
		}
		if _, ok := seen[n]; ok {
			continue
		}
		seen[n] = struct{}{}
		out = append(out, n)
	}
	if len(out) > MaxDomainAliases {
		return nil, fmt.Errorf("at most %d domain aliases", MaxDomainAliases)
	}
	if out == nil {
		out = []string{}
	}
	return out, nil
}

var laravelQueueNameRe = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_-]{0,63}$`)

func LaravelQueueNames(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "default", nil
	}
	seen := map[string]bool{}
	var names []string
	for _, part := range strings.Split(raw, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if !laravelQueueNameRe.MatchString(part) {
			return "", fmt.Errorf("invalid queue name %q", part)
		}
		if seen[part] {
			continue
		}
		seen[part] = true
		names = append(names, part)
	}
	if len(names) == 0 {
		return "default", nil
	}
	if len(names) > 8 {
		return "", fmt.Errorf("at most 8 queue names")
	}
	return strings.Join(names, ","), nil
}

func LaravelQueueWorkers(n int) (int, error) {
	if n < 1 {
		return 1, nil
	}
	if n > 8 {
		return 0, fmt.Errorf("at most 8 workers per queue")
	}
	return n, nil
}

func Email(v string) error {
	v = strings.TrimSpace(v)
	if v == "" {
		return nil
	}
	if len(v) > 120 || !strings.Contains(v, "@") || strings.Contains(v, " ") {
		return fmt.Errorf("invalid email")
	}
	return nil
}

func ScanTarget(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", fmt.Errorf("target required")
	}
	if strings.ContainsAny(raw, " \t\n\r") {
		return "", fmt.Errorf("invalid target")
	}
	if !strings.Contains(raw, "://") {
		raw = "http://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil {
		return "", fmt.Errorf("invalid target URL")
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", fmt.Errorf("target must be an http(s) URL")
	}
	if u.User != nil {
		return "", fmt.Errorf("target must not contain credentials")
	}
	host := strings.ToLower(u.Hostname())
	if host == "" {
		return "", fmt.Errorf("invalid target host")
	}
	if host != "localhost" && net.ParseIP(host) == nil {
		if err := Domain(host); err != nil {
			return "", fmt.Errorf("invalid target host")
		}
	}
	return u.String(), nil
}

func RelUploadPath(rel string) (string, error) {
	rel = filepath.ToSlash(strings.TrimSpace(rel))
	rel = strings.TrimPrefix(rel, "/")
	if rel == "" {
		return "", nil
	}
	if strings.ContainsRune(rel, 0) || strings.Contains(rel, "\\") {
		return "", fmt.Errorf("invalid relative path")
	}
	var parts []string
	for _, p := range strings.Split(rel, "/") {
		if p == "" || p == "." {
			continue
		}
		if p == ".." {
			return "", fmt.Errorf("invalid relative path")
		}
		parts = append(parts, p)
	}
	return strings.Join(parts, "/"), nil
}

func NginxSnippet(raw string) (string, error) {
	server, inner, _, err := SplitNginxRewrite(raw)
	if err != nil {
		return "", err
	}
	return server + inner, nil
}

// SplitNginxRewrite places location blocks in the server context.
// Directives that are not inside a location stay inside the default location /
// unless the snippet already defines location /, in which case skipRoot is true.
func SplitNginxRewrite(raw string) (server, inner string, skipRoot bool, err error) {
	lines, err := nginxRewriteLines(raw)
	if err != nil || len(lines) == 0 {
		return "", "", false, err
	}
	skipRoot = rewriteSkipsRoot(lines)
	var serverLines, innerLines []string
	depth := 0
	inLoc := false
	locDepth := 0
	for _, line := range lines {
		comment := strings.HasPrefix(line, "#")
		startLoc := !comment && depth == 0 && strings.HasPrefix(strings.ToLower(line), "location")
		if startLoc {
			inLoc = true
			locDepth = depth
		}
		if inLoc || skipRoot {
			serverLines = append(serverLines, line)
		} else {
			innerLines = append(innerLines, line)
		}
		if comment {
			continue
		}
		depth += strings.Count(line, "{") - strings.Count(line, "}")
		if inLoc && depth <= locDepth {
			inLoc = false
		}
	}
	return indentNginx(serverLines, "    "), indentNginx(innerLines, "        "), skipRoot, nil
}

func nginxRewriteLines(raw string) ([]string, error) {
	raw = strings.ReplaceAll(raw, "\r\n", "\n")
	raw = strings.ReplaceAll(raw, "\r", "\n")
	if strings.ContainsRune(raw, 0) {
		return nil, fmt.Errorf("invalid nginx rewrite")
	}
	if len(raw) > 16384 {
		return nil, fmt.Errorf("nginx rewrite is too long")
	}
	var out []string
	depth := 0
	n := 0
	for _, line := range strings.Split(raw, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		n++
		if n > 200 {
			return nil, fmt.Errorf("at most 200 nginx rewrite lines")
		}
		if strings.HasPrefix(line, "#") {
			out = append(out, line)
			continue
		}
		low := strings.ToLower(line)
		low = accessLogOffRe.ReplaceAllString(low, " ")
		if strings.Contains(low, "access_log") {
			return nil, fmt.Errorf("nginx rewrite can only use access_log off")
		}
		for _, bad := range []string{
			"include ", "proxy_pass", "fastcgi_", "uwsgi_", "scgi_", "grpc_",
			"memcached_", "mirror ", "dav_", "perl", "js_", "load_module",
			"ssl_certificate", "listen ", "server_name",
			"error_log", "client_body", "stub_status", "auth_basic",
			"http ", "server ", "upstream ", "map ",
		} {
			if strings.Contains(low, bad) {
				return nil, fmt.Errorf("nginx rewrite cannot use %s", strings.TrimSpace(bad))
			}
		}
		if strings.HasPrefix(low, "root ") || strings.HasPrefix(low, "alias ") {
			if strings.Contains(line, "..") {
				return nil, fmt.Errorf("nginx rewrite path cannot contain ..")
			}
		}
		open := strings.Count(line, "{")
		close := strings.Count(line, "}")
		depth += open - close
		if depth < 0 {
			return nil, fmt.Errorf("unbalanced braces in nginx rewrite")
		}
		out = append(out, line)
	}
	if depth != 0 {
		return nil, fmt.Errorf("unbalanced braces in nginx rewrite")
	}
	return out, nil
}

func rewriteSkipsRoot(lines []string) bool {
	depth := 0
	for _, line := range lines {
		if strings.HasPrefix(line, "#") {
			continue
		}
		if depth == 0 && ownsRootLocation(line) {
			return true
		}
		depth += strings.Count(line, "{") - strings.Count(line, "}")
	}
	return false
}

func ownsRootLocation(line string) bool {
	low := strings.ToLower(strings.TrimSpace(line))
	if !strings.HasPrefix(low, "location") {
		return false
	}
	rest := strings.TrimSpace(strings.TrimPrefix(low, "location"))
	rest = strings.TrimSpace(strings.TrimSuffix(rest, "{"))
	if strings.HasPrefix(rest, "=") {
		rest = strings.TrimSpace(rest[1:])
	} else if strings.HasPrefix(rest, "^~") {
		rest = strings.TrimSpace(rest[2:])
	}
	return rest == "/"
}

func indentNginx(lines []string, pad string) string {
	if len(lines) == 0 {
		return ""
	}
	var b strings.Builder
	for _, line := range lines {
		b.WriteString(pad)
		b.WriteString(line)
		b.WriteByte('\n')
	}
	return b.String()
}

func DBIdent(name string) error {
	if !dbRe.MatchString(name) {
		return fmt.Errorf("database name must start with a letter and use A-Z, 0-9, _")
	}
	return nil
}

func PHPVersion(v string) error {
	switch v {
	case "7.4", "8.1", "8.2", "8.3", "8.4":
		return nil
	default:
		return fmt.Errorf("unsupported PHP version")
	}
}

var (
	phpExtRe  = regexp.MustCompile(`^[a-z][a-z0-9_-]{0,40}$`)
	phpSizeRe = regexp.MustCompile(`(?i)^\d+[KMG]?$`)
	phpTZRe   = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$`)
	phpIdleRe = regexp.MustCompile(`^\d+[sm]?$`)
	phpFnRe   = regexp.MustCompile(`^[a-zA-Z0-9_, ]*$`)
)

func PHPExtName(name string) error {
	n := strings.ToLower(strings.TrimSpace(name))
	if !phpExtRe.MatchString(n) {
		return fmt.Errorf("invalid PHP extension name")
	}
	if strings.Contains(n, "..") {
		return fmt.Errorf("invalid PHP extension name")
	}
	return nil
}

func PHPSize(v, field string) error {
	if !phpSizeRe.MatchString(strings.TrimSpace(v)) {
		return fmt.Errorf("invalid %s (use e.g. 256M)", field)
	}
	return nil
}

func PHPTimezone(v string) error {
	if !phpTZRe.MatchString(strings.TrimSpace(v)) {
		return fmt.Errorf("invalid timezone")
	}
	return nil
}

func PHPIdleTimeout(v string) error {
	if !phpIdleRe.MatchString(strings.TrimSpace(v)) {
		return fmt.Errorf("invalid idle timeout (use e.g. 10s)")
	}
	return nil
}

const maxSiteConfigBytes = 256 << 10

func SiteConfigText(kind, body string) error {
	kind = strings.TrimSpace(kind)
	if kind == "" {
		kind = "config"
	}
	if strings.ContainsRune(body, 0) {
		return fmt.Errorf("%s config is not text", kind)
	}
	if len(body) > maxSiteConfigBytes {
		return fmt.Errorf("%s config is too long", kind)
	}
	return nil
}

func PHPDisableFunctions(v string) error {
	if !phpFnRe.MatchString(v) {
		return fmt.Errorf("invalid disable_functions list")
	}
	return nil
}

func PHPFPM(pm string, maxChildren, startServers, minSpare, maxSpare, maxRequests, maxExec, maxInput int) error {
	switch pm {
	case "ondemand", "dynamic", "static":
	default:
		return fmt.Errorf("pm must be ondemand, dynamic, or static")
	}
	if maxChildren < 1 || maxChildren > 256 {
		return fmt.Errorf("max children must be 1-256")
	}
	if startServers < 1 || startServers > maxChildren {
		return fmt.Errorf("start servers must be 1-%d", maxChildren)
	}
	if minSpare < 1 || minSpare > maxChildren {
		return fmt.Errorf("min spare servers must be 1-%d", maxChildren)
	}
	if maxSpare < minSpare || maxSpare > maxChildren {
		return fmt.Errorf("max spare servers must be %d-%d", minSpare, maxChildren)
	}
	if pm == "dynamic" && (startServers < minSpare || startServers > maxSpare) {
		return fmt.Errorf("start servers must be between min spare (%d) and max spare (%d)", minSpare, maxSpare)
	}
	if maxRequests < 0 || maxRequests > 100000 {
		return fmt.Errorf("max requests must be 0-100000")
	}
	if maxExec < 0 || maxExec > 3600 {
		return fmt.Errorf("max execution time must be 0-3600")
	}
	if maxInput < 0 || maxInput > 3600 {
		return fmt.Errorf("max input time must be 0-3600")
	}
	return nil
}

func TermCWD(homeRoot, username, raw string, asRoot bool) (string, error) {
	raw = strings.TrimSpace(strings.ReplaceAll(raw, "\\", "/"))
	if raw == "" {
		return "", nil
	}
	if strings.ContainsRune(raw, 0) {
		return "", fmt.Errorf("invalid cwd")
	}
	if asRoot {
		if !strings.HasPrefix(raw, "/") {
			return "", fmt.Errorf("cwd must be absolute")
		}
		p := filepath.Clean(raw)
		if !filepath.IsAbs(p) {
			return "", fmt.Errorf("invalid cwd")
		}
		return p, nil
	}
	return AccountPath(homeRoot, username, raw, "")
}

func AccountPath(homeRoot, username, raw, domain string) (string, error) {
	if err := LinuxUser(username); err != nil {
		return "", err
	}
	home := filepath.Clean(filepath.Join(homeRoot, username))
	raw = strings.TrimSpace(strings.ReplaceAll(raw, "\\", "/"))
	if raw == "" {
		if domain == "" {
			return "", fmt.Errorf("document root is required")
		}
		raw = filepath.Join("domains", domain, "public_html")
	}
	var abs string
	if filepath.IsAbs(raw) {
		abs = filepath.Clean(raw)
	} else {
		abs = filepath.Clean(filepath.Join(home, raw))
	}
	rel, err := filepath.Rel(home, abs)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return "", fmt.Errorf("path must stay inside the account home")
	}
	return abs, nil
}

var deniedDocRoots = []string{
	"/bin", "/boot", "/dev", "/etc", "/lib", "/lib32", "/lib64", "/libx32",
	"/proc", "/root", "/run", "/sbin", "/snap", "/sys", "/tmp", "/usr",
	"/var/backups", "/var/cache", "/var/lib", "/var/lock", "/var/log", "/var/run", "/var/spool",
}

// DocRoot accepts a path inside the account home, or an absolute directory on another disk.
// System locations and other accounts stay rejected.
func DocRoot(homeRoot, username, raw, domain string) (string, error) {
	if err := LinuxUser(username); err != nil {
		return "", err
	}
	raw = strings.TrimSpace(strings.ReplaceAll(raw, "\\", "/"))
	if strings.ContainsRune(raw, 0) {
		return "", fmt.Errorf("invalid document root")
	}
	if raw == "" || !strings.HasPrefix(raw, "/") {
		return AccountPath(homeRoot, username, raw, domain)
	}
	abs := path.Clean(raw)
	if !strings.HasPrefix(abs, "/") || abs == "/" {
		return "", fmt.Errorf("document root must be a directory")
	}
	resolved, err := resolveDocRoot(abs)
	if err != nil {
		return "", err
	}
	if err := safeDocRoot(homeRoot, username, resolved); err != nil {
		return "", err
	}
	return resolved, nil
}

func safeDocRoot(homeRoot, username, abs string) error {
	abs = path.Clean(abs)
	if !strings.HasPrefix(abs, "/") || abs == "/" {
		return fmt.Errorf("document root must be a directory")
	}
	root := path.Clean(strings.ReplaceAll(homeRoot, "\\", "/"))
	if !strings.HasPrefix(root, "/") || root == "/" {
		root = "/home"
	}
	own := path.Clean(root + "/" + username)
	insideOwn := abs == own || strings.HasPrefix(abs, own+"/")
	if abs == root || (strings.HasPrefix(abs, root+"/") && !insideOwn) {
		return fmt.Errorf("path must stay inside this account or on another mounted disk")
	}
	if !insideOwn && strings.Count(strings.Trim(abs, "/"), "/") < 1 {
		return fmt.Errorf("document root must be a directory on the mounted disk, not the disk itself")
	}
	for _, prefix := range deniedDocRoots {
		if abs == prefix || strings.HasPrefix(abs, prefix+"/") {
			return fmt.Errorf("document root cannot be under %s", prefix)
		}
	}
	return nil
}

func resolveDocRoot(abs string) (string, error) {
	cur := abs
	var tail []string
	for {
		if cur == "/" {
			return abs, nil
		}
		if _, err := os.Lstat(cur); err == nil {
			resolved, err := filepath.EvalSymlinks(cur)
			if err != nil {
				return "", fmt.Errorf("document root: %w", err)
			}
			resolved = path.Clean(filepath.ToSlash(resolved))
			if !strings.HasPrefix(resolved, "/") {
				resolved = "/" + resolved
			}
			if len(tail) > 0 {
				resolved = path.Clean(resolved + "/" + path.Join(tail...))
			}
			return resolved, nil
		}
		parent := path.Dir(cur)
		if parent == cur {
			return abs, nil
		}
		tail = append([]string{path.Base(cur)}, tail...)
		cur = parent
	}
}

func RelHome(homeRoot, username, abs string) string {
	home := filepath.Clean(filepath.Join(homeRoot, username))
	rel, err := filepath.Rel(home, filepath.Clean(abs))
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return abs
	}
	return filepath.ToSlash(rel)
}

func HomeJail(homeRoot, username string) (home, tmp string, err error) {
	if err := LinuxUser(username); err != nil {
		return "", "", err
	}
	home = filepath.Clean(filepath.Join(homeRoot, username))
	return home, filepath.Join(home, "tmp"), nil
}

// Rehome maps a path inside oldUser's home onto newUser's home.
// A relative path is unchanged. A path outside that home is unchanged.
func Rehome(homeRoot, oldUser, newUser, raw string) string {
	raw = strings.TrimSpace(strings.ReplaceAll(raw, "\\", "/"))
	if raw == "" || oldUser == "" || newUser == "" || oldUser == newUser || !strings.HasPrefix(raw, "/") {
		return raw
	}
	root := path.Clean(strings.ReplaceAll(homeRoot, "\\", "/"))
	if root == "." || root == "/" || !strings.HasPrefix(root, "/") {
		root = "/home"
	}
	oldHome := path.Clean(root + "/" + oldUser)
	newHome := path.Clean(root + "/" + newUser)
	clean := path.Clean(raw)
	if clean == oldHome || strings.HasPrefix(clean, oldHome+"/") {
		return newHome + strings.TrimPrefix(clean, oldHome)
	}
	return clean
}

func Printable(s string) bool {
	for _, r := range s {
		if r == 0 || (!unicode.IsPrint(r) && r != '\n' && r != '\r' && r != '\t') {
			return false
		}
	}
	return true
}

func ProxyURL(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", fmt.Errorf("proxy URL required")
	}
	u, err := url.Parse(s)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" {
		return "", fmt.Errorf("proxy URL must be http:// or https://host[:port][/path]")
	}
	if strings.ContainsAny(s, " \n\t;{}") {
		return "", fmt.Errorf("invalid proxy URL")
	}
	if !strings.HasSuffix(s, "/") && u.Path == "" {
		s += "/"
	}
	return s, nil
}

func SiteKind(kind string) (string, error) {
	k := strings.ToLower(strings.TrimSpace(kind))
	switch k {
	case "", "php":
		return "php", nil
	case "proxy", "nginx", "nodejs", "python", "go", "rust", "docker":
		return k, nil
	default:
		return "", fmt.Errorf("unknown site type %q", kind)
	}
}

func IsAppKind(kind string) bool {
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case "nodejs", "python", "go", "rust", "docker":
		return true
	default:
		return false
	}
}

func DefaultAppCmd(kind string) string {
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case "nodejs":
		return "node server.js"
	case "python":
		return "python3 app.py"
	case "go":
		return "go run ."
	case "rust":
		return "cargo run --release"
	case "docker":
		return "docker compose up --build --abort-on-container-exit"
	default:
		return ""
	}
}

func AppCommand(s string) (string, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return "", fmt.Errorf("start command required")
	}
	if len(s) > 500 {
		return "", fmt.Errorf("start command too long")
	}
	if strings.ContainsAny(s, "\n\r\x00") {
		return "", fmt.Errorf("invalid start command")
	}
	return s, nil
}

func AppPort(n int) error {
	if n < 1024 || n > 65535 {
		return fmt.Errorf("app port must be 1024-65535")
	}
	switch n {
	case 80, 443, 8080, 8443, 3306, 5432, 6379:
		return fmt.Errorf("port %d is reserved", n)
	}
	return nil
}
