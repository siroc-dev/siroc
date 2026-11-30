package software

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestVodModuleSource(t *testing.T) {
	const commit = "cf4da9ba2a639e2b51146450e0458e5d5857922c"
	url := vodModuleArchive(commit)
	if !stringsContains(url, "github.com/frank-kios/nginx-vod-module/archive/"+commit+".tar.gz") {
		t.Fatalf("archive: %s", url)
	}
	if vodModuleStamp(commit) != "frank-kios@cf4da9ba2a63" {
		t.Fatalf("stamp: %s", vodModuleStamp(commit))
	}
	if vodHeadURL() != "https://api.github.com/repos/frank-kios/nginx-vod-module/commits/HEAD" {
		t.Fatalf("head url: %s", vodHeadURL())
	}
}

func TestFetchVodHead(t *testing.T) {
	const commit = "2c1eb385fa6c8018b38e0fa19a6ce36cdab6d69c"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("User-Agent") != "siroc" {
			t.Errorf("user agent: %s", r.Header.Get("User-Agent"))
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"sha":"` + commit + `","commit":{"message":"latest"}}`))
	}))
	defer srv.Close()
	got, err := fetchVodHead(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	if got != commit {
		t.Fatalf("commit: %s", got)
	}
	if _, err := parseVodHead([]byte(`{"sha":"abc"}`)); err == nil {
		t.Fatal("short sha accepted")
	}
	if _, err := parseVodHead([]byte(`not-json`)); err == nil {
		t.Fatal("invalid json accepted")
	}
}

func TestStampBaseIgnoresVodChoice(t *testing.T) {
	commit := "cf4da9ba2a639e2b51146450e0458e5d5857922c"
	old := "1.26.0 vod=1.33 lua=v0.10.26 ndk=v0.3.3 cc=-O2"
	off := "1.26.0 vod=off lua=v0.10.26 ndk=v0.3.3 cc=-O2"
	on := "1.26.0 vod=" + vodModuleStamp(commit) + " lua=v0.10.26 ndk=v0.3.3 cc=-O2"
	if stampBase(old) != stampBase(off) || stampBase(off) != stampBase(on) {
		t.Fatalf("base changed: %q %q %q", stampBase(old), stampBase(off), stampBase(on))
	}
	if stampVod(old) != "1.33" || stampVod(on) != vodModuleStamp(commit) || stampVod(off) != "off" {
		t.Fatalf("vod token: %q %q %q", stampVod(old), stampVod(on), stampVod(off))
	}
}

func TestParseVodChoice(t *testing.T) {
	if !parseVodChoice("on", false) || parseVodChoice("off", true) {
		t.Fatal("explicit choice")
	}
	if !parseVodChoice("", true) || parseVodChoice("", false) {
		t.Fatal("missing choice follows the installed module")
	}
}
