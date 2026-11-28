package weblog

import "testing"

func TestLookupSystemLog(t *testing.T) {
	s, ok := lookupSystemLog("panel-auth")
	if !ok || s.Path != "/var/log/siroc/auth.log" || s.Group != "panel" {
		t.Fatalf("%#v %v", s, ok)
	}
	if _, ok := lookupSystemLog("../passwd"); ok {
		t.Fatal("reject unknown id")
	}
	ssh, ok := lookupSystemLog("ssh-login")
	if !ok || ssh.Group != "ssh" || ssh.Kind != "logins" {
		t.Fatalf("ssh login %#v %v", ssh, ok)
	}
	if systemLogCatalog()[0].ID == "ssh-login" {
		t.Fatal("ssh logins should not replace the panel group")
	}
}

func TestPHPFpmLogID(t *testing.T) {
	id, ok := phpFpmLogID("php8.3-fpm.log")
	if !ok || id != "php-fpm-8.3" {
		t.Fatalf("%q %v", id, ok)
	}
	if _, ok := phpFpmLogID("../x-fpm.log"); ok {
		t.Fatal("reject")
	}
}
