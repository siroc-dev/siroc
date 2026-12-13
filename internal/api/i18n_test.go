package api

import (
	"bytes"
	"context"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/siroc-dev/siroc/internal/config"
	"github.com/siroc-dev/siroc/internal/i18n"
	"github.com/siroc-dev/siroc/internal/store"
)

func i18nTestServer(t *testing.T) *Server {
	t.Helper()
	dir := t.TempDir()
	st, err := store.Open(filepath.Join(dir, "panel.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	return &Server{Cfg: config.Config{DataDir: dir, DisableTLS: true}, Store: st}
}

func i18nUpload(t *testing.T, s *Server, body string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	part, err := w.CreateFormFile("file", "pack.json")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write([]byte(body)); err != nil {
		t.Fatal(err)
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/settings/i18n", &buf)
	req.Header.Set("Content-Type", w.FormDataContentType())
	rec := httptest.NewRecorder()
	s.uploadI18n(rec, req)
	return rec
}

func i18nWithCode(method, code string) *http.Request {
	req := httptest.NewRequest(method, "/api/i18n/"+code, nil)
	rctx := chi.NewRouteContext()
	rctx.URLParams.Add("code", code)
	return req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
}

func TestI18nUploadListAndDelete(t *testing.T) {
	s := i18nTestServer(t)
	rec := httptest.NewRecorder()
	s.listI18n(rec, httptest.NewRequest(http.MethodGet, "/api/i18n", nil))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"default":"en"`) {
		t.Fatalf("list %d %s", rec.Code, rec.Body.String())
	}

	rec = i18nUpload(t, s, `{"code":"en","name":"English","messages":{"nav.dashboard":"Nope"}}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("en upload %d %s", rec.Code, rec.Body.String())
	}
	rec = i18nUpload(t, s, `{"code":"../ja","name":"Bad","messages":{}}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("bad code %d %s", rec.Code, rec.Body.String())
	}
	rec = i18nUpload(t, s, `not-json`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("json %d %s", rec.Code, rec.Body.String())
	}

	rec = i18nUpload(t, s, `{"code":"ja","name":"日本語","messages":{"nav.dashboard":"ダッシュボード","nope":"x"}}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("ja upload %d %s", rec.Code, rec.Body.String())
	}
	rec = httptest.NewRecorder()
	s.getI18n(rec, i18nWithCode(http.MethodGet, "ja"))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "ダッシュボード") || strings.Contains(rec.Body.String(), `"nope"`) {
		t.Fatalf("get ja %d %s", rec.Code, rec.Body.String())
	}

	body := bytes.NewBufferString(`{"code":"ja"}`)
	req := httptest.NewRequest(http.MethodPut, "/api/settings/i18n/default", body)
	rec = httptest.NewRecorder()
	s.putI18nDefault(rec, req)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"default":"ja"`) {
		t.Fatalf("default %d %s", rec.Code, rec.Body.String())
	}
	req = httptest.NewRequest(http.MethodPut, "/api/settings/i18n/default", strings.NewReader(`{"code":"zz"}`))
	rec = httptest.NewRecorder()
	s.putI18nDefault(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("unknown default %d", rec.Code)
	}

	rec = httptest.NewRecorder()
	s.deleteI18n(rec, i18nWithCode(http.MethodDelete, "ja"))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"default":"en"`) || strings.Contains(rec.Body.String(), `"code":"ja"`) {
		t.Fatalf("delete %d %s", rec.Code, rec.Body.String())
	}
	rec = httptest.NewRecorder()
	s.getI18n(rec, i18nWithCode(http.MethodGet, "ja"))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("ja still there %d", rec.Code)
	}
}

func TestI18nOverrideBuiltinThai(t *testing.T) {
	s := i18nTestServer(t)
	rec := i18nUpload(t, s, `{"code":"th","name":"ไทย","messages":{"nav.dashboard":"CUSTOM"}}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"overridden":true`) {
		t.Fatalf("override %d %s", rec.Code, rec.Body.String())
	}
	rec = httptest.NewRecorder()
	s.getI18n(rec, i18nWithCode(http.MethodGet, "th"))
	if !strings.Contains(rec.Body.String(), "CUSTOM") {
		t.Fatalf("custom thai %s", rec.Body.String())
	}
	rec = httptest.NewRecorder()
	s.deleteI18n(rec, i18nWithCode(http.MethodDelete, "th"))
	if rec.Code != http.StatusOK {
		t.Fatalf("restore %d %s", rec.Code, rec.Body.String())
	}
	rec = httptest.NewRecorder()
	s.getI18n(rec, i18nWithCode(http.MethodGet, "th"))
	pack, _ := i18n.Builtin("th")
	if !strings.Contains(rec.Body.String(), pack.Messages["nav.dashboard"]) || strings.Contains(rec.Body.String(), "CUSTOM") {
		t.Fatalf("builtin thai %s", rec.Body.String())
	}
}

func TestI18nTemplateAndSize(t *testing.T) {
	s := i18nTestServer(t)
	rec := httptest.NewRecorder()
	s.i18nTemplate(rec, httptest.NewRequest(http.MethodGet, "/api/settings/i18n/template", nil))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"nav.dashboard"`) || !strings.Contains(rec.Body.String(), `"code": "xx"`) {
		t.Fatalf("template %d %s", rec.Code, rec.Body.String()[:80])
	}
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	part, err := w.CreateFormFile("file", "big.json")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(bytes.Repeat([]byte("a"), i18nUploadMax+1)); err != nil {
		t.Fatal(err)
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/settings/i18n", &buf)
	req.Header.Set("Content-Type", w.FormDataContentType())
	rec = httptest.NewRecorder()
	s.uploadI18n(rec, req)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "2 MB") {
		t.Fatalf("size %d %s", rec.Code, rec.Body.String())
	}
}

func TestI18nDeleteEnglishRejected(t *testing.T) {
	s := i18nTestServer(t)
	rec := httptest.NewRecorder()
	s.deleteI18n(rec, i18nWithCode(http.MethodDelete, "en"))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("delete en %d", rec.Code)
	}
	var index i18nIndex
	rec = httptest.NewRecorder()
	s.listI18n(rec, httptest.NewRequest(http.MethodGet, "/api/i18n", nil))
	if err := json.Unmarshal(rec.Body.Bytes(), &index); err != nil {
		t.Fatal(err)
	}
	if len(index.Languages) != 4 || index.Languages[0].Code != "en" || index.Languages[1].Code != "th" {
		t.Fatalf("%#v", index.Languages)
	}
}
