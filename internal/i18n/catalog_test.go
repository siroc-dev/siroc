package i18n

import (
	"strings"
	"testing"
)

func TestBuiltinPacksShareKeys(t *testing.T) {
	en, ok := Builtin("en")
	if !ok || en.Name != "English" || len(en.Messages) == 0 {
		t.Fatalf("english pack %#v", en.Name)
	}
	for _, code := range []string{"th", "zh", "fr"} {
		pack, ok := Builtin(code)
		if !ok {
			t.Fatalf("missing %s", code)
		}
		if len(pack.Messages) != len(en.Messages) {
			t.Fatalf("%s has %d keys, english has %d", code, len(pack.Messages), len(en.Messages))
		}
		for key := range en.Messages {
			if _, ok := pack.Messages[key]; !ok {
				t.Errorf("%s missing %s", code, key)
			}
		}
		for key := range pack.Messages {
			if _, ok := en.Messages[key]; !ok {
				t.Errorf("%s has extra %s", code, key)
			}
		}
	}
	if _, ok := Builtin("ja"); ok {
		t.Fatal("ja is not built in")
	}
}

func TestParseUpload(t *testing.T) {
	raw := []byte(`{"code":"ja","name":"日本語","messages":{"nav.dashboard":"ダッシュボード","nope":"x","login.title":"  "}}`)
	pack, err := ParseUpload(raw)
	if err != nil {
		t.Fatal(err)
	}
	if pack.Code != "ja" || pack.Messages["nav.dashboard"] != "ダッシュボード" {
		t.Fatalf("%#v", pack)
	}
	if _, ok := pack.Messages["nope"]; ok {
		t.Fatal("unknown key kept")
	}
	if _, ok := pack.Messages["login.title"]; ok {
		t.Fatal("blank value kept")
	}
	if _, err := ParseUpload([]byte(`{"code":"en","name":"English","messages":{}}`)); err == nil || !strings.Contains(err.Error(), "built in") {
		t.Fatalf("en err %v", err)
	}
	if _, err := ParseUpload([]byte(`{"code":"../th","name":"Thai","messages":{}}`)); err == nil {
		t.Fatal("path accepted")
	}
	if _, err := ParseUpload([]byte(`not json`)); err == nil {
		t.Fatal("bad json accepted")
	}
}

func TestApply(t *testing.T) {
	got := Apply("Installing {name}", map[string]string{"name": "nginx"})
	if got != "Installing nginx" {
		t.Fatal(got)
	}
}

func TestEnglishTemplateKeepsKeys(t *testing.T) {
	tpl := EnglishTemplate()
	en, _ := Builtin("en")
	if tpl.Code != "xx" || tpl.Name != "Language name" || len(tpl.Messages) != len(en.Messages) {
		t.Fatalf("template code %s name %s keys %d", tpl.Code, tpl.Name, len(tpl.Messages))
	}
	if tpl.Messages["nav.dashboard"] != "Dashboard" {
		t.Fatal(tpl.Messages["nav.dashboard"])
	}
}
