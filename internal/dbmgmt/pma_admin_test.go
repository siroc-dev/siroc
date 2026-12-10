package dbmgmt

import (
	"strings"
	"testing"
)

func TestPMAAdminSQL(t *testing.T) {
	sql, err := PMAAdminSQL("p@ss'w\\ord12")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"'siroc_pma'@'127.0.0.1'",
		`IDENTIFIED BY 'p@ss\'w\\ord12'`,
		"GRANT ALL PRIVILEGES ON *.* TO 'siroc_pma'@'127.0.0.1' WITH GRANT OPTION;",
		"FLUSH PRIVILEGES;",
	} {
		if !strings.Contains(sql, want) {
			t.Fatalf("missing %q in %s", want, sql)
		}
	}
	if strings.Contains(sql, "@'%'") || strings.Contains(sql, "@'localhost'") {
		t.Fatalf("admin login must stay on 127.0.0.1: %s", sql)
	}
	if _, err := PMAAdminSQL("short"); err == nil {
		t.Fatal("expected short password error")
	}
}
