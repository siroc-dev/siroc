//go:build linux

package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/exec"
	"strings"
	"time"

	"github.com/siroc-dev/siroc/internal/config"
	"github.com/siroc-dev/siroc/internal/panelcert"
	"github.com/siroc-dev/siroc/internal/rpc"
)

func panelCertPaths(req rpc.PanelCertReq) panelcert.Paths {
	cfg := config.Load()
	if req.DataDir == "" {
		req.DataDir = cfg.DataDir
	}
	if req.CertFile == "" {
		req.CertFile = cfg.TLSCert
	}
	if req.KeyFile == "" {
		req.KeyFile = cfg.TLSKey
	}
	return panelcert.Paths{DataDir: req.DataDir, CertFile: req.CertFile, KeyFile: req.KeyFile}
}

func panelCertView(st panelcert.Status) rpc.PanelCertStatus {
	out := rpc.PanelCertStatus{
		IP:          st.IP,
		Email:       st.Email,
		Issuer:      st.Issuer,
		IPs:         st.IPs,
		CoversIP:    st.CoversIP,
		LetsEncrypt: st.LetsEncrypt,
		Message:     st.Message,
	}
	if !st.NotAfter.IsZero() {
		out.NotAfter = st.NotAfter.UTC().Format(time.RFC3339)
	}
	return out
}

func panelCertStatus(req rpc.PanelCertReq) rpc.PanelCertStatus {
	paths := panelCertPaths(req)
	return panelCertView(panelcert.Describe(paths.CertFile))
}

func issuePanelCert(req rpc.PanelCertReq) (rpc.PanelCertStatus, error) {
	return issuePanelCertOpt(req, true)
}

func issuePanelCertOpt(req rpc.PanelCertReq, installTimer bool) (rpc.PanelCertStatus, error) {
	paths := panelCertPaths(req)
	if installTimer {
		if err := panelcert.InstallRenewTimer(paths.DataDir); err != nil {
			fmt.Printf("panel certificate timer: %v\n", err)
		}
	}
	st, err := panelcert.Ensure("", paths)
	if err != nil {
		return panelCertView(st), err
	}
	return panelCertView(st), nil
}

func panelUnitEnv(key, fallback string) string {
	b, err := os.ReadFile("/etc/systemd/system/siroc-panel.service")
	if err != nil {
		return fallback
	}
	return panelcert.UnitEnv(string(b), key, fallback)
}

// releaseMistakenCertJob stops a renewal unit that was pointed at siroc-agent.
// That process never exits, so systemd skips every later run.
func releaseMistakenCertJob() {
	b, err := os.ReadFile("/etc/systemd/system/siroc-panel-cert.service")
	if err != nil || !strings.Contains(string(b), "siroc-agent") {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if exec.CommandContext(ctx, "systemctl", "is-active", "--quiet", "siroc-panel-cert.service").Run() != nil {
		return
	}
	log.Printf("panel certificate: stopping a renewal pointed at siroc-agent")
	_ = exec.CommandContext(ctx, "systemctl", "stop", "siroc-panel-cert.service").Run()
}

// maintainPanelCertAsync waits until this process is listening, then fixes the
// renewal units. systemctl during startup deadlocks the agent's own restart
// and the panel reports that the agent is not running.
func maintainPanelCertAsync() {
	go func() {
		time.Sleep(2 * time.Second)
		releaseMistakenCertJob()
		maintainPanelCert()
	}()
}

// maintainPanelCert rewrites the renewal timer so it runs siroc-panel.
// It does not start the oneshot. apt's service restart would wait for that job.
func maintainPanelCert() {
	if panelUnitEnv("SIROC_TLS", "1") == "0" {
		return
	}
	dataDir := panelUnitEnv("SIROC_DATA_DIR", config.Load().DataDir)
	if err := panelcert.InstallRenewTimer(dataDir); err != nil {
		log.Printf("panel certificate timer: %v", err)
	}
}
