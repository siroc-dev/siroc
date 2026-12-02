package security

import (
	"strings"

	"github.com/siroc-dev/siroc/internal/rpc"
)

// ufwRuleArgs builds a ufw allow/deny command.
//
// The short form (ufw allow 3306/tcp) cannot be mixed with from/to.
// A source needs the long form: ufw allow from ADDR to any port 3306 proto tcp.
// Anywhere-style sources stay on the short form so ufw does not reject them.
func ufwRuleArgs(req rpc.FirewallRuleReq) []string {
	action := strings.TrimSpace(req.Action)
	port := strings.TrimSpace(req.Port)
	proto := strings.ToLower(strings.TrimSpace(req.Proto))
	source := strings.TrimSpace(req.Source)
	switch strings.ToLower(source) {
	case "", "any", "anywhere", "0.0.0.0/0", "::/0":
		source = ""
	}
	if source == "" {
		spec := port
		if proto != "" && proto != "any" {
			spec = port + "/" + proto
		}
		return []string{action, spec}
	}
	args := []string{action, "from", source, "to", "any", "port", port}
	if proto != "" && proto != "any" {
		args = append(args, "proto", proto)
	}
	return args
}
