package api

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/siroc-dev/siroc/internal/i18n"
)

const (
	settingLanguage = "panel.language"
	settingI18nRev  = "panel.i18n.rev"
	i18nUploadMax   = 2 << 20
)

type i18nLanguage struct {
	Code       string `json:"code"`
	Name       string `json:"name"`
	Builtin    bool   `json:"builtin"`
	Overridden bool   `json:"overridden"`
	Translated int    `json:"translated"`
	Total      int    `json:"total"`
}

type i18nIndex struct {
	Default   string         `json:"default"`
	Rev       string         `json:"rev"`
	Languages []i18nLanguage `json:"languages"`
}

func (s *Server) i18nDir() string {
	return filepath.Join(s.Cfg.DataDir, "i18n")
}

func (s *Server) i18nPath(code string) string {
	return filepath.Join(s.i18nDir(), code+".json")
}

func (s *Server) bumpI18nRev() {
	_ = s.Store.SetSetting(settingI18nRev, strconv.FormatInt(time.Now().UnixNano(), 10))
}

func (s *Server) readI18nFile(code string) (i18n.Pack, bool) {
	if !i18n.ValidCode(code) || code == "en" {
		return i18n.Pack{}, false
	}
	raw, err := os.ReadFile(s.i18nPath(code))
	if err != nil {
		return i18n.Pack{}, false
	}
	pack, err := i18n.ParseUpload(raw)
	if err != nil || pack.Code != code {
		return i18n.Pack{}, false
	}
	return pack, true
}

func (s *Server) languageAvailable(code string) bool {
	if _, ok := i18n.Builtin(code); ok {
		return true
	}
	_, ok := s.readI18nFile(code)
	return ok
}

func (s *Server) effectivePack(code string) (i18n.Pack, bool, bool) {
	if pack, ok := s.readI18nFile(code); ok {
		return pack, true, true
	}
	pack, ok := i18n.Builtin(code)
	return pack, false, ok
}

func (s *Server) customCodes() []string {
	entries, err := os.ReadDir(s.i18nDir())
	if err != nil {
		return nil
	}
	var codes []string
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		code := strings.TrimSuffix(entry.Name(), ".json")
		if _, ok := i18n.Builtin(code); ok {
			continue
		}
		if _, ok := s.readI18nFile(code); ok {
			codes = append(codes, code)
		}
	}
	return codes
}

func (s *Server) i18nDefault() string {
	code := s.settingOr(settingLanguage, "en")
	if s.languageAvailable(code) {
		return code
	}
	_ = s.Store.SetSetting(settingLanguage, "en")
	return "en"
}

func (s *Server) i18nIndex() i18nIndex {
	codes := i18n.SortedCodes(s.customCodes())
	rows := make([]i18nLanguage, 0, len(codes))
	for _, code := range codes {
		pack, overridden, ok := s.effectivePack(code)
		if !ok {
			continue
		}
		_, builtin := i18n.Builtin(code)
		done, total := i18n.CountTranslated(pack.Messages)
		rows = append(rows, i18nLanguage{
			Code:       code,
			Name:       pack.Name,
			Builtin:    builtin,
			Overridden: overridden && builtin,
			Translated: done,
			Total:      total,
		})
	}
	return i18nIndex{
		Default:   s.i18nDefault(),
		Rev:       s.settingOr(settingI18nRev, "0"),
		Languages: rows,
	}
}

func (s *Server) listI18n(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, s.i18nIndex())
}

func (s *Server) getI18n(w http.ResponseWriter, r *http.Request) {
	code := chi.URLParam(r, "code")
	pack, _, ok := s.effectivePack(code)
	if !ok {
		http.NotFound(w, r)
		return
	}
	writeJSON(w, http.StatusOK, pack)
}

func (s *Server) putI18nDefault(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Code string `json:"code"`
	}
	if !decode(w, r, &body) {
		return
	}
	code := strings.TrimSpace(body.Code)
	if !s.languageAvailable(code) {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("unknown language"))
		return
	}
	if err := s.Store.SetSetting(settingLanguage, code); err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	s.bumpI18nRev()
	writeJSON(w, http.StatusOK, s.i18nIndex())
}

func (s *Server) i18nTemplate(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Disposition", `attachment; filename="en.json"`)
	w.Header().Set("Cache-Control", "no-store")
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	_ = enc.Encode(i18n.EnglishTemplate())
}

func (s *Server) uploadI18n(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, i18nUploadMax+512)
	if err := r.ParseMultipartForm(i18nUploadMax); err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("file too large (max 2 MB)"))
		return
	}
	file, _, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("file is required"))
		return
	}
	defer file.Close()
	raw, err := io.ReadAll(io.LimitReader(file, i18nUploadMax+1))
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("could not read file"))
		return
	}
	if len(raw) > i18nUploadMax {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("file too large (max 2 MB)"))
		return
	}
	pack, err := i18n.ParseUpload(raw)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := os.MkdirAll(s.i18nDir(), 0750); err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	body, err := json.MarshalIndent(pack, "", "  ")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	body = append(body, '\n')
	tmp, err := os.CreateTemp(s.i18nDir(), "pack-*.json")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	tmpName := tmp.Name()
	_, fileErr := tmp.Write(body)
	closeErr := tmp.Close()
	if fileErr != nil || closeErr != nil {
		_ = os.Remove(tmpName)
		writeErrStatus(w, fmt.Errorf("could not save file"))
		return
	}
	if err := os.Rename(tmpName, s.i18nPath(pack.Code)); err != nil {
		_ = os.Remove(tmpName)
		writeErrStatus(w, err)
		return
	}
	s.bumpI18nRev()
	writeJSON(w, http.StatusOK, s.i18nIndex())
}

func writeErrStatus(w http.ResponseWriter, err error) {
	writeErr(w, http.StatusInternalServerError, err)
}

func (s *Server) deleteI18n(w http.ResponseWriter, r *http.Request) {
	code := chi.URLParam(r, "code")
	if code == "en" {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("English cannot be removed"))
		return
	}
	if !i18n.ValidCode(code) {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid language code"))
		return
	}
	_, builtin := i18n.Builtin(code)
	path := s.i18nPath(code)
	_, statErr := os.Stat(path)
	if statErr != nil {
		if builtin {
			writeJSON(w, http.StatusOK, s.i18nIndex())
			return
		}
		writeErr(w, http.StatusNotFound, fmt.Errorf("language not found"))
		return
	}
	if err := os.Remove(path); err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	if !builtin && s.settingOr(settingLanguage, "en") == code {
		if err := s.Store.SetSetting(settingLanguage, "en"); err != nil {
			writeErr(w, http.StatusInternalServerError, err)
			return
		}
	}
	s.bumpI18nRev()
	writeJSON(w, http.StatusOK, s.i18nIndex())
}
