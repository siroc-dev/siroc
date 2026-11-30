package panelcert

import (
	"fmt"
	"path/filepath"
	"strings"
)

// RenewService is the systemd unit that renews the panel certificate.
// TimeoutStartSec covers the ACME challenge. A oneshot left at the manager
// default can be stopped before Let's Encrypt answers.
func RenewService(dataDir, exe string) string {
	return fmt.Sprintf(`[Unit]
Description=Renew the Siroc panel certificate
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
TimeoutStartSec=10min
TimeoutStopSec=20s
Environment=SIROC_DATA_DIR=%s
ExecStart=%s issue-cert
`, dataDir, exe)
}

// RenewTimer runs the renewal twice a day. issue-cert does nothing while the
// certificate still has more than two days left, so one failed attempt still
// has another chance before a six-day certificate expires.
func RenewTimer() string {
	return `[Unit]
Description=Renew the Siroc panel certificate twice a day

[Timer]
OnCalendar=*-*-* 03,15:17:00
Persistent=true
RandomizedDelaySec=1h

[Install]
WantedBy=timers.target
`
}

// PanelCommand returns the siroc-panel binary the renewal timer must run.
// A timer pointed at siroc-agent starts a second agent, which never exits,
// so later renewals are skipped.
func PanelCommand(self string, exists func(string) bool) (string, error) {
	self = strings.TrimSpace(self)
	var candidates []string
	if filepath.Base(self) == "siroc-panel" {
		candidates = append(candidates, self)
	}
	if dir := filepath.Dir(self); dir != "" && dir != "." {
		candidates = append(candidates, filepath.Join(dir, "siroc-panel"))
	}
	candidates = append(candidates, "/siroc/bin/siroc-panel", "/usr/local/bin/siroc-panel")
	seen := map[string]bool{}
	for _, path := range candidates {
		if seen[path] || !usableBin(path) || !exists(path) {
			continue
		}
		seen[path] = true
		return path, nil
	}
	return "", fmt.Errorf("siroc-panel binary was not found")
}

func usableBin(path string) bool {
	return strings.HasPrefix(path, "/") && !strings.ContainsAny(path, "\r\n\t '\"`$\\;")
}

// NeedRestartConf tells apt's needrestart to leave the certificate oneshot
// alone. Restarting it runs a renewal and waits until that renewal exits.
func NeedRestartConf() string {
	return `# Written by Siroc. The certificate renewal is a oneshot, not a daemon.
$nrconf{override_rc}{qr(^siroc-panel-cert\.service$)} = 0;
`
}

// UnitEnv reads Environment=KEY=value from a systemd unit. A missing key
// returns fallback.
func UnitEnv(text, key, fallback string) string {
	prefix := "Environment=" + key + "="
	for _, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		if !strings.HasPrefix(line, prefix) {
			continue
		}
		v := strings.Trim(strings.TrimSpace(strings.TrimPrefix(line, prefix)), `"`)
		if v != "" {
			return v
		}
	}
	return fallback
}
