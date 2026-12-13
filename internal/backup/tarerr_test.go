package backup

import "testing"

func TestTarChangedOK(t *testing.T) {
	out := []byte("tar: doujin89/domains/doujin89.net/public_html/wp-content: file changed as we read it\ntar: Exiting with failure status due to previous errors\n")
	if !tarChangedOK(1, out) {
		t.Fatal("live directory")
	}
	if !tarChangedOK(1, []byte("tar: cache/object.php: file removed before we read it\n")) {
		t.Fatal("removed while reading")
	}
	if tarChangedOK(2, out) {
		t.Fatal("fatal exit")
	}
	if tarChangedOK(1, []byte("tar: doujin89: Cannot open: Permission denied\ntar: Exiting with failure status due to previous errors\n")) {
		t.Fatal("permission error")
	}
	if tarChangedOK(1, nil) {
		t.Fatal("empty output")
	}
	if tarChangedOK(0, out) {
		t.Fatal("success is not the changed-file case")
	}
}
