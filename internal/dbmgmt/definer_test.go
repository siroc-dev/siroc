package dbmgmt

import (
	"strings"
	"testing"
)

func TestSplitDefiner(t *testing.T) {
	user, host, ok := splitDefiner("lw3pay_f4iqbf@%")
	if !ok || user != "lw3pay_f4iqbf" || host != "%" {
		t.Fatalf("%q %q %v", user, host, ok)
	}
	user, host, ok = splitDefiner("`lw3pay_f4iqbf`@`127.0.0.1`")
	if !ok || user != "lw3pay_f4iqbf" || host != "127.0.0.1" {
		t.Fatalf("quoted %q %q %v", user, host, ok)
	}
	if _, _, ok := splitDefiner("root"); ok {
		t.Fatal("accepted a definer without a host")
	}
}

func TestRetargetMissingPercent(t *testing.T) {
	accounts := map[string][]string{"lw3pay_f4iqbf": {"localhost", "127.0.0.1"}}
	if got := retargetHost("lw3pay_f4iqbf", "%", accounts, nil); got != "127.0.0.1" {
		t.Fatalf("missing %% -> %s", got)
	}
	if got := retargetHost("lw3pay_f4iqbf", "127.0.0.1", accounts, nil); got != "" {
		t.Fatalf("live host retargeted to %s", got)
	}
	ignore := map[string]map[string]bool{"lw3pay_f4iqbf": {"%": true}}
	accounts["lw3pay_f4iqbf"] = append(accounts["lw3pay_f4iqbf"], "%")
	if got := retargetHost("lw3pay_f4iqbf", "%", accounts, ignore); got != "127.0.0.1" {
		t.Fatalf("pending drop -> %s", got)
	}
}

func TestPreferDefinerHost(t *testing.T) {
	if got := preferDefinerHost([]string{"%", "localhost", "203.0.113.10"}); got != "localhost" {
		t.Fatalf("localhost %s", got)
	}
	if got := preferDefinerHost([]string{"%", "203.0.113.10", "127.0.0.1"}); got != "127.0.0.1" {
		t.Fatalf("tcp %s", got)
	}
	if got := preferDefinerHost([]string{"%", "203.0.113.10"}); got != "203.0.113.10" {
		t.Fatalf("other %s", got)
	}
}

func TestViewReplaceSQL(t *testing.T) {
	sql, err := viewReplaceSQL("lw3pay_f4iqbf", "orders", "lw3pay_f4iqbf", "127.0.0.1", "DEFINER", "SELECT 1")
	if err != nil {
		t.Fatal(err)
	}
	want := "CREATE OR REPLACE DEFINER=`lw3pay_f4iqbf`@`127.0.0.1` SQL SECURITY DEFINER VIEW `lw3pay_f4iqbf`.`orders` AS SELECT 1"
	if sql != want {
		t.Fatalf("%s", sql)
	}
}

func TestTriggerReplaceSQL(t *testing.T) {
	sql, err := triggerReplaceSQL("shop", "bi_users", "shop_u", "localhost", "before", "insert", "users", "ROW", "SET NEW.a = 1")
	if err != nil {
		t.Fatal(err)
	}
	for _, part := range []string{"DROP TRIGGER IF EXISTS `shop`.`bi_users`", "DEFINER=`shop_u`@`localhost`", "BEFORE INSERT", "SET NEW.a = 1"} {
		if !strings.Contains(sql, part) {
			t.Fatalf("missing %s in %s", part, sql)
		}
	}
}

func TestStripDefinerMarker(t *testing.T) {
	got, ok := stripDefinerMarker("SELECT 1\n-- SIROC_END_7f3a\n")
	if !ok || got != "SELECT 1" {
		t.Fatalf("%q %v", got, ok)
	}
	got, ok = stripDefinerMarker("SELECT 1;\n-- SIROC_END_7f3a")
	if !ok || got != "SELECT 1" {
		t.Fatalf("semi %q %v", got, ok)
	}
}
