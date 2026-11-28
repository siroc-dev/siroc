package auth

import (
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const AuthLogPath = "/var/log/siroc/auth.log"

func ClientIP(r *http.Request) string {
	host := strings.TrimSpace(r.RemoteAddr)
	if h, _, err := net.SplitHostPort(host); err == nil {
		return h
	}
	return host
}

func LogFailure(ip, username string) {
	writeLogin(ip, username, "failed")
}

func LogSuccess(ip, username string) {
	writeLogin(ip, username, "ok")
}

func loginLine(when time.Time, result, ip, username string) string {
	return when.UTC().Format("2006-01-02 15:04:05") + " siroc login " + result + " ip=" + ip + " user=" + username + "\n"
}

func writeLogin(ip, username, result string) {
	ip = strings.TrimSpace(ip)
	if ip == "" {
		return
	}
	username = strings.Map(func(r rune) rune {
		if r == ' ' || r == '\t' || r == '\n' {
			return '_'
		}
		return r
	}, strings.TrimSpace(username))
	if username == "" {
		username = "-"
	}
	if len(username) > 64 {
		username = username[:64]
	}
	if result != "ok" && result != "failed" {
		result = "failed"
	}
	_ = os.MkdirAll(filepath.Dir(AuthLogPath), 0750)
	f, err := os.OpenFile(AuthLogPath, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0640)
	if err != nil {
		return
	}
	_, _ = f.WriteString(loginLine(time.Now(), result, ip, username))
	_ = f.Close()
}
