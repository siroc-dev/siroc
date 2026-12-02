package security

import (
	"strings"
	"testing"

	"github.com/siroc-dev/siroc/internal/rpc"
)

func TestUFWRuleArgs(t *testing.T) {
	cases := []struct {
		name string
		req  rpc.FirewallRuleReq
		want string
	}{
		{
			name: "port only",
			req:  rpc.FirewallRuleReq{Action: "allow", Port: "3306", Proto: "tcp"},
			want: "allow 3306/tcp",
		},
		{
			name: "anywhere cidr uses short form",
			req:  rpc.FirewallRuleReq{Action: "allow", Port: "3306", Proto: "tcp", Source: "0.0.0.0/0"},
			want: "allow 3306/tcp",
		},
		{
			name: "anywhere word",
			req:  rpc.FirewallRuleReq{Action: "deny", Port: "22", Proto: "tcp", Source: "Anywhere"},
			want: "deny 22/tcp",
		},
		{
			name: "specific source",
			req:  rpc.FirewallRuleReq{Action: "allow", Port: "3306", Proto: "tcp", Source: "203.0.113.10"},
			want: "allow from 203.0.113.10 to any port 3306 proto tcp",
		},
		{
			name: "cidr and udp",
			req:  rpc.FirewallRuleReq{Action: "deny", Port: "53", Proto: "udp", Source: "10.0.0.0/8"},
			want: "deny from 10.0.0.0/8 to any port 53 proto udp",
		},
		{
			name: "any proto",
			req:  rpc.FirewallRuleReq{Action: "allow", Port: "8080", Proto: "any", Source: "192.168.1.20"},
			want: "allow from 192.168.1.20 to any port 8080",
		},
		{
			name: "port range",
			req:  rpc.FirewallRuleReq{Action: "allow", Port: "30000:30100", Proto: "tcp", Source: "10.1.0.0/16"},
			want: "allow from 10.1.0.0/16 to any port 30000:30100 proto tcp",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := strings.Join(ufwRuleArgs(tc.req), " ")
			if got != tc.want {
				t.Fatalf("got %q want %q", got, tc.want)
			}
		})
	}
}
