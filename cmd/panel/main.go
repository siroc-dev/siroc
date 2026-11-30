package main

import (
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"golang.org/x/term"

	"github.com/siroc-dev/siroc/internal/admincli"
	"github.com/siroc-dev/siroc/internal/api"
	"github.com/siroc-dev/siroc/internal/auth"
	"github.com/siroc-dev/siroc/internal/config"
	"github.com/siroc-dev/siroc/internal/panelcert"
	"github.com/siroc-dev/siroc/internal/rpc"
	"github.com/siroc-dev/siroc/internal/store"
	"github.com/siroc-dev/siroc/internal/version"
)

func main() {
	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "version", "-v", "--version":
			fmt.Println(version.Current())
			return
		case "passwd-admin", "reset-admin":
			if err := runPasswdAdmin(os.Args[2:]); err != nil {
				log.Fatal(err)
			}
			return
		case "issue-cert":
			if err := runIssueCert(); err != nil {
				log.Fatal(err)
			}
			return
		case "backup-cron":
			if err := runBackupCron(os.Args[2:]); err != nil {
				log.Fatal(err)
			}
			return
		}
	}
	log.Printf("siroc-panel %s", version.Current())
	cfg := config.Load()
	if err := os.MkdirAll(cfg.DataDir, 0750); err != nil {
		log.Fatal(err)
	}
	st, err := store.Open(cfg.DBPath)
	if err != nil {
		log.Fatal(err)
	}
	defer st.Close()

	var static fs.FS
	webDir := os.Getenv("SIROC_WEB_DIR")
	if webDir == "" {
		webDir = filepath.Join(cfg.InstallRoot, "web", "dist")
	}
	if _, err := os.Stat(filepath.Join(webDir, "index.html")); err == nil {
		static = os.DirFS(webDir)
	}

	srv := &api.Server{
		Cfg:    cfg,
		Store:  st,
		Auth:   auth.New(st),
		Agent:  rpc.NewClient(cfg.SocketPath),
		Static: static,
	}
	if err := srv.SyncBackupCron(); err != nil {
		log.Printf("backup cron: %v", err)
	}
	if err := srv.ListenAndServe(); err != nil {
		log.Fatal(err)
	}
}

func runIssueCert() error {
	cfg := config.Load()
	if cfg.DisableTLS {
		fmt.Println("TLS is off. Skipping the panel certificate.")
		return nil
	}
	// A renewal started by systemd must not call systemctl. The restart job
	// waits for this process, and systemctl waits for that job.
	if os.Getenv("INVOCATION_ID") == "" {
		if err := panelcert.InstallRenewTimer(cfg.DataDir); err != nil {
			fmt.Fprintf(os.Stderr, "certificate renewal timer: %s\n", err)
		}
	}
	st, err := panelcert.Ensure("", panelcert.Paths{DataDir: cfg.DataDir, CertFile: cfg.TLSCert, KeyFile: cfg.TLSKey})
	if st.Message != "" {
		fmt.Println(st.Message)
	}
	if !st.NotAfter.IsZero() {
		fmt.Printf("certificate for %s expires %s\n", st.IP, st.NotAfter.UTC().Format(time.RFC3339))
	}
	return err
}

func runBackupCron(args []string) error {
	if len(args) < 1 {
		return fmt.Errorf("usage: siroc-panel backup-cron <id>")
	}
	id, err := strconv.ParseInt(args[0], 10, 64)
	if err != nil || id <= 0 {
		return fmt.Errorf("usage: siroc-panel backup-cron <id>")
	}
	cfg := config.Load()
	st, err := store.Open(cfg.DBPath)
	if err != nil {
		return err
	}
	defer st.Close()
	srv := &api.Server{Cfg: cfg, Store: st, Agent: rpc.NewClient(cfg.SocketPath)}
	return srv.RunScheduledBackup(id)
}

func runPasswdAdmin(args []string) error {
	cfg := config.Load()
	st, err := store.Open(cfg.DBPath)
	if err != nil {
		return err
	}
	defer st.Close()
	var username, password string
	if len(args) > 0 {
		username = args[0]
	}
	var user, pass string
	if term.IsTerminal(int(os.Stdin.Fd())) {
		user, pass, err = admincli.ResetInteractive(st, username, os.Stdin, os.Stdout, func() (string, error) {
			secret, rerr := term.ReadPassword(int(os.Stdin.Fd()))
			if rerr != nil {
				return "", rerr
			}
			return string(secret), nil
		})
		if errors.Is(err, admincli.ErrAborted) {
			fmt.Println("Cancelled.")
			return nil
		}
	} else {
		if len(args) > 1 {
			password = args[1]
		}
		user, pass, err = admincli.ResetAdmin(st, username, password)
	}
	if err != nil {
		return err
	}
	fmt.Printf("Admin password reset for %s\n", user)
	fmt.Printf("New password: %s\n", pass)
	fmt.Println("Existing sessions for this admin were signed out.")
	return nil
}
