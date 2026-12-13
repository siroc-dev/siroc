package i18n

import (
	"embed"
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"
)

//go:embed en.json th.json zh.json fr.json
var files embed.FS

const builtinOrder = "en,th,zh,fr"

var codeRE = regexp.MustCompile(`^[a-z]{2,3}(-[a-zA-Z0-9]{2,8})?$`)

// Pack is a language file. Messages are keyed by stable ids such as nav.dashboard.
type Pack struct {
	Code     string            `json:"code"`
	Name     string            `json:"name"`
	Messages map[string]string `json:"messages"`
}

var builtin map[string]Pack

func init() {
	builtin = map[string]Pack{}
	for _, code := range BuiltinCodes() {
		raw, err := files.ReadFile(code + ".json")
		if err != nil {
			panic(err)
		}
		var pack Pack
		if err := json.Unmarshal(raw, &pack); err != nil {
			panic(err)
		}
		if pack.Code != code {
			panic(fmt.Sprintf("i18n %s.json has code %s", code, pack.Code))
		}
		if pack.Messages == nil {
			pack.Messages = map[string]string{}
		}
		builtin[code] = pack
	}
}

// BuiltinCodes is the shipped language order.
func BuiltinCodes() []string {
	return strings.Split(builtinOrder, ",")
}

// Builtin returns a copy of a shipped pack.
func Builtin(code string) (Pack, bool) {
	pack, ok := builtin[code]
	if !ok {
		return Pack{}, false
	}
	return clone(pack), true
}

// EnglishKeys are the source message ids.
func EnglishKeys() map[string]struct{} {
	en := builtin["en"]
	out := make(map[string]struct{}, len(en.Messages))
	for k := range en.Messages {
		out[k] = struct{}{}
	}
	return out
}

// EnglishTemplate is the file an admin downloads and translates.
func EnglishTemplate() Pack {
	en, _ := Builtin("en")
	en.Code = "xx"
	en.Name = "Language name"
	return en
}

// ValidCode reports whether code can be used in a file name.
func ValidCode(code string) bool {
	return codeRE.MatchString(code)
}

// ParseUpload checks an admin upload and drops keys that are not in the English catalog.
func ParseUpload(raw []byte) (Pack, error) {
	var pack Pack
	if err := json.Unmarshal(raw, &pack); err != nil {
		return Pack{}, fmt.Errorf("invalid json")
	}
	pack.Code = strings.TrimSpace(pack.Code)
	pack.Name = strings.TrimSpace(pack.Name)
	if pack.Code == "en" {
		return Pack{}, fmt.Errorf("English is built in")
	}
	if !ValidCode(pack.Code) {
		return Pack{}, fmt.Errorf("invalid language code")
	}
	if pack.Name == "" || utf8.RuneCountInString(pack.Name) > 64 || hasControl(pack.Name) {
		return Pack{}, fmt.Errorf("language name is required")
	}
	keys := EnglishKeys()
	cleaned := make(map[string]string, len(pack.Messages))
	for k, v := range pack.Messages {
		if _, ok := keys[k]; !ok {
			continue
		}
		if strings.TrimSpace(v) == "" {
			continue
		}
		cleaned[k] = v
	}
	pack.Messages = cleaned
	return pack, nil
}

// CountTranslated counts non-empty English keys present in messages.
func CountTranslated(messages map[string]string) (done, total int) {
	en := builtin["en"].Messages
	total = len(en)
	for k := range en {
		if strings.TrimSpace(messages[k]) != "" {
			done++
		}
	}
	return done, total
}

// Apply replaces {name} placeholders.
func Apply(msg string, vars map[string]string) string {
	if len(vars) == 0 || !strings.Contains(msg, "{") {
		return msg
	}
	for k, v := range vars {
		msg = strings.ReplaceAll(msg, "{"+k+"}", v)
	}
	return msg
}

func clone(pack Pack) Pack {
	next := make(map[string]string, len(pack.Messages))
	for k, v := range pack.Messages {
		next[k] = v
	}
	pack.Messages = next
	return pack
}

func hasControl(s string) bool {
	for _, r := range s {
		if r < 0x20 || r == 0x7f {
			return true
		}
	}
	return false
}

// SortedCodes returns codes in a stable order, builtins first.
func SortedCodes(extra []string) []string {
	out := append([]string{}, BuiltinCodes()...)
	seen := map[string]bool{}
	for _, code := range out {
		seen[code] = true
	}
	rest := make([]string, 0, len(extra))
	for _, code := range extra {
		if seen[code] || !ValidCode(code) {
			continue
		}
		seen[code] = true
		rest = append(rest, code)
	}
	sort.Strings(rest)
	return append(out, rest...)
}
