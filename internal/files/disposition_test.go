package files

import (
	"strings"
	"testing"
)

func TestContentDispositionKeepsTheName(t *testing.T) {
	got := contentDisposition("index.php")
	if !strings.Contains(got, `filename="index.php"`) || !strings.Contains(got, "filename*=UTF-8''index.php") {
		t.Fatalf("%s", got)
	}
}

func TestContentDispositionStripsHeaderBreaks(t *testing.T) {
	got := contentDisposition("a\"b\r\nc.php")
	if strings.ContainsAny(got, "\r\n\"") && strings.Count(got, `"`) != 2 {
		t.Fatalf("%q", got)
	}
	if !strings.Contains(got, `filename="abc.php"`) {
		t.Fatalf("%s", got)
	}
}

func TestContentDispositionEncodesNonASCII(t *testing.T) {
	got := contentDisposition("รายงาน.pdf")
	if strings.Contains(got, "รายงาน") {
		t.Fatalf("raw non-ascii in header: %s", got)
	}
	if !strings.Contains(got, "filename*=UTF-8''") || !strings.Contains(got, "%") {
		t.Fatalf("%s", got)
	}
	if !strings.Contains(got, ".pdf") {
		t.Fatalf("%s", got)
	}
}
