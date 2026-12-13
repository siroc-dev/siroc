package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestDownloadAsNavigation(t *testing.T) {
	nav := httptest.NewRequest(http.MethodGet, "/api/files/download", nil)
	nav.Header.Set("Sec-Fetch-Mode", "navigate")
	nav.Header.Set("Accept", "text/html")
	if !downloadAsNavigation(nav) {
		t.Fatal("link click")
	}
	fetchReq := httptest.NewRequest(http.MethodGet, "/api/files/download", nil)
	fetchReq.Header.Set("Sec-Fetch-Mode", "cors")
	fetchReq.Header.Set("Accept", "*/*")
	if downloadAsNavigation(fetchReq) {
		t.Fatal("fetch")
	}
	legacy := httptest.NewRequest(http.MethodGet, "/api/files/download", nil)
	legacy.Header.Set("Accept", "text/html,application/xhtml+xml")
	if !downloadAsNavigation(legacy) {
		t.Fatal("legacy navigation")
	}
}

func TestWriteDownloadErrStaysOnThePage(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api/files/download?user=a&path=/x", nil)
	req.Header.Set("Sec-Fetch-Mode", "navigate")
	rec := httptest.NewRecorder()
	writeDownloadErr(rec, req, http.StatusBadRequest, errString("cannot download a symlink"))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status %d", rec.Code)
	}
	body := rec.Body.String()
	if !strings.Contains(body, "history.back()") || !strings.Contains(body, "cannot download a symlink") {
		t.Fatalf("%s", body)
	}
	if strings.Contains(body, "<script>") && strings.Contains(body, "</") && strings.Count(body, "<script>") != 1 {
		t.Fatalf("script %s", body)
	}
}

type errString string

func (e errString) Error() string { return string(e) }
