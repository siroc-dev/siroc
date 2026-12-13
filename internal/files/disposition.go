package files

import (
	"fmt"
	"net/url"
	"strings"
	"unicode"
)

// contentDisposition is an attachment header the browser will accept.
// The ASCII filename is a fallback. filename* keeps the real name, including
// names that are not ASCII. Raw newlines or quotes would make Go drop the header.
func contentDisposition(name string) string {
	name = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f || r == '"' || r == '\\' || r == '/' {
			return -1
		}
		return r
	}, name)
	name = strings.TrimSpace(name)
	if name == "" || name == "." || name == ".." {
		name = "download"
	}
	ascii := strings.Map(func(r rune) rune {
		if r > 127 || !unicode.IsPrint(r) {
			return '_'
		}
		return r
	}, name)
	ascii = strings.Trim(ascii, " .")
	if ascii == "" {
		ascii = "download"
	}
	return fmt.Sprintf(`attachment; filename="%s"; filename*=UTF-8''%s`, ascii, url.PathEscape(name))
}
