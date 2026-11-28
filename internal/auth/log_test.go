package auth

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestClientIPStripsPort(t *testing.T) {
	r := httptest.NewRequest(http.MethodPost, "/api/login", nil)
	r.RemoteAddr = "203.0.113.9:54321"
	if got := ClientIP(r); got != "203.0.113.9" {
		t.Fatalf("got %q", got)
	}
}

func TestAuthFailLineFormat(t *testing.T) {
	when := time.Date(2026, 10, 2, 0, 4, 0, 0, time.UTC)
	failed := loginLine(when, "failed", "203.0.113.9", "admin")
	if !strings.Contains(failed, "siroc login failed ip=203.0.113.9 user=admin") {
		t.Fatalf("line=%q", failed)
	}
	ok := loginLine(when, "ok", "203.0.113.9", "admin")
	if strings.Contains(ok, "login failed") || !strings.Contains(ok, "siroc login ok ip=203.0.113.9 user=admin") {
		t.Fatalf("line=%q", ok)
	}
}
