//go:build linux

package dbmgmt

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

func ensureTzinfoBin(engine string) (string, error) {
	if p := findTzinfoBin(engine); p != "" {
		return p, nil
	}
	pkg := tzinfoClientPackage(engine, debInstalled("mariadb-server"), debInstalled("mysql-community-server"), debInstalled("mysql-server"))
	if pkg == "" {
		return "", fmt.Errorf("mysql_tzinfo_to_sql is not installed")
	}
	if err := aptInstallTzinfo(pkg); err != nil {
		return "", fmt.Errorf("mysql_tzinfo_to_sql is not installed: %w", err)
	}
	if p := findTzinfoBin(engine); p != "" {
		return p, nil
	}
	return "", fmt.Errorf("mysql_tzinfo_to_sql is not installed")
}

func findTzinfoBin(engine string) string {
	for _, name := range tzinfoBinNames() {
		if p, err := exec.LookPath(name); err == nil {
			return p
		}
	}
	for _, p := range tzinfoSearchPaths(engine) {
		if regularFile(p) {
			return p
		}
	}
	for _, name := range []string{"mariadbd", "mysqld", "mariadb", "mysql"} {
		p, err := exec.LookPath(name)
		if err != nil {
			continue
		}
		if resolved, err := filepath.EvalSymlinks(p); err == nil {
			p = resolved
		}
		dir := filepath.Dir(p)
		for _, n := range tzinfoBinNames() {
			cand := filepath.Join(dir, n)
			if regularFile(cand) {
				return cand
			}
		}
	}
	return ""
}

func regularFile(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.Mode().IsRegular()
}

func debInstalled(pkg string) bool {
	out, err := exec.Command("dpkg-query", "-W", "-f", "${Status}", pkg).Output()
	return err == nil && strings.Contains(string(out), "ok installed")
}

func aptInstallTzinfo(pkg string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, "apt-get",
		"-y",
		"-o", "Dpkg::Options::=--force-confdef",
		"-o", "Dpkg::Options::=--force-confold",
		"install", "--no-install-recommends", pkg,
	)
	cmd.Env = append(os.Environ(),
		"DEBIAN_FRONTEND=noninteractive",
		"NEEDRESTART_MODE=a",
		"UCF_FORCE_CONFFOLD=1",
	)
	out, err := cmd.CombinedOutput()
	if err != nil {
		msg := strings.TrimSpace(string(out))
		if msg == "" {
			msg = err.Error()
		}
		return fmt.Errorf("apt-get install %s: %s", pkg, tailLines(msg, 6))
	}
	return nil
}

func tailLines(s string, n int) string {
	lines := strings.Split(s, "\n")
	if len(lines) > n {
		lines = lines[len(lines)-n:]
	}
	return strings.Join(lines, "\n")
}
