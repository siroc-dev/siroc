//go:build linux

package pma

import (
	"os"
	"strings"

	"github.com/siroc-dev/siroc/internal/dbmgmt"
	"github.com/siroc-dev/siroc/internal/rpc"
	"github.com/siroc-dev/siroc/internal/secret"
)

const adminPassFile = "/opt/siroc/pma-root"

// RootSignon opens phpMyAdmin as a local administrator that can see every database.
// The MySQL root account uses the unix socket, so PHP cannot log in as root.
// A dedicated account on 127.0.0.1 holds the same privileges.
func RootSignon() (*rpc.PMASignonResp, error) {
	if err := Ensure(); err != nil {
		return nil, err
	}
	pass, err := adminPassword()
	if err != nil {
		return nil, err
	}
	if err := (&dbmgmt.Manager{}).EnsurePMAAdmin(pass); err != nil {
		return nil, err
	}
	return Signon(rpc.PMASignonReq{DBUser: dbmgmt.PMAAdminUser, Password: pass, Host: "127.0.0.1"})
}

func adminPassword() (string, error) {
	if b, err := os.ReadFile(adminPassFile); err == nil {
		s := strings.TrimSpace(string(b))
		if len(s) >= 8 {
			return s, nil
		}
	}
	pass, err := secret.RandomPassword(24)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll("/opt/siroc", 0755); err != nil {
		return "", err
	}
	if err := os.WriteFile(adminPassFile, []byte(pass+"\n"), 0600); err != nil {
		return "", err
	}
	_ = os.Chmod(adminPassFile, 0600)
	return pass, nil
}
