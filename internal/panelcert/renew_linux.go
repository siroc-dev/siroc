//go:build linux

package panelcert

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const (
	renewServicePath = "/etc/systemd/system/siroc-panel-cert.service"
	renewTimerPath   = "/etc/systemd/system/siroc-panel-cert.timer"
)

// InstallRenewTimer writes the renewal units and enables them.
// A machine without systemd returns the error to the caller, which keeps the
// certificate that was just issued.
func InstallRenewTimer(dataDir string) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if resolved, rerr := filepath.EvalSymlinks(exe); rerr == nil && resolved != "" {
		exe = resolved
	}
	bin, err := PanelCommand(exe, regularFile)
	if err != nil {
		return err
	}
	service := RenewService(dataDir, bin)
	timer := RenewTimer()
	if err := os.WriteFile(renewServicePath, []byte(service), 0644); err != nil {
		return fmt.Errorf("write %s: %w", renewServicePath, err)
	}
	if err := os.WriteFile(renewTimerPath, []byte(timer), 0644); err != nil {
		return fmt.Errorf("write %s: %w", renewTimerPath, err)
	}
	installNeedRestartSkip()
	if out, err := runSystemctl("daemon-reload"); err != nil {
		return fmt.Errorf("reload systemd: %s", out)
	}
	if out, err := runSystemctl("enable", "--now", "siroc-panel-cert.timer"); err != nil {
		return fmt.Errorf("enable certificate timer: %s", out)
	}
	return nil
}

// installNeedRestartSkip keeps apt from running systemctl restart on this
// oneshot. A missing needrestart install is left untouched.
func installNeedRestartSkip() {
	dir := "/etc/needrestart/conf.d"
	st, err := os.Stat(dir)
	if err != nil || !st.IsDir() {
		return
	}
	_ = os.WriteFile(filepath.Join(dir, "siroc-panel-cert.conf"), []byte(NeedRestartConf()), 0644)
}

func runSystemctl(args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "systemctl", args...).CombinedOutput()
	if ctx.Err() == context.DeadlineExceeded {
		return out, fmt.Errorf("systemctl %s timed out", strings.Join(args, " "))
	}
	return out, err
}

func regularFile(path string) bool {
	st, err := os.Stat(path)
	return err == nil && !st.IsDir()
}
