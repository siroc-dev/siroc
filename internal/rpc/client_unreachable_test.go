package rpc

import (
	"errors"
	"strings"
	"testing"
)

func TestUnreachableHidesRequestURL(t *testing.T) {
	c := NewClient("/var/run/siroc/agent.sock")
	err := c.unreachable(errors.New(`Post "http://agent/backup/run": dial unix /var/run/siroc/agent.sock: connect: connection refused`))
	got := err.Error()
	if strings.Contains(got, "http://agent") {
		t.Fatalf("request URL leaked into job message: %s", got)
	}
	if !strings.Contains(got, "agent is not running") || !strings.Contains(got, "/var/run/siroc/agent.sock") {
		t.Fatalf("got %s", got)
	}
	if !agentDialFailure(err) {
		t.Fatal("dial failure should be retried")
	}
}

func TestUnreachableOtherCauses(t *testing.T) {
	c := NewClient("/var/run/siroc/agent.sock")
	cases := []struct {
		in   string
		want string
		dial bool
	}{
		{`Post "http://agent/backup/run": dial unix /var/run/siroc/agent.sock: connect: no such file or directory`, "agent is not running", true},
		{`Post "http://agent/backup/run": dial unix /var/run/siroc/agent.sock: connect: permission denied`, "permission denied", false},
		{`Post "http://agent/backup/run": context deadline exceeded (Client.Timeout exceeded while awaiting headers)`, "timed out waiting for the agent", false},
		{`Post "http://agent/backup/run": EOF`, "agent closed the connection", false},
	}
	for _, tc := range cases {
		err := c.unreachable(errors.New(tc.in))
		if !strings.Contains(err.Error(), tc.want) {
			t.Fatalf("%s: got %s", tc.want, err.Error())
		}
		if agentDialFailure(err) != tc.dial {
			t.Fatalf("%s: dial=%v", tc.want, agentDialFailure(err))
		}
	}
}
