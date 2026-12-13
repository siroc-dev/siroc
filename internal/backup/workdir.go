package backup

import (
	"path"
	"sort"
	"strings"
)

// mountSpace is one real filesystem the backup may use for its working archive.
type mountSpace struct {
	Target   string
	FS       string
	Avail    uint64
	ReadOnly bool
}

// workdirFromRoot is <mount>/siroc-tmp, or /siroc-tmp when the mount is /.
func workdirFromRoot(root string) string {
	root = path.Clean(strings.TrimSpace(root))
	if root == "/" {
		return "/siroc-tmp"
	}
	if !strings.HasPrefix(root, "/") || strings.Contains(root, "..") {
		return ""
	}
	return root + "/siroc-tmp"
}

func workMountOK(m mountSpace) bool {
	if m.ReadOnly || m.Avail == 0 || skipWorkFS[m.FS] {
		return false
	}
	target := path.Clean(strings.TrimSpace(m.Target))
	if target == "." || !strings.HasPrefix(target, "/") || strings.Contains(target, "..") {
		return false
	}
	if strings.ContainsAny(m.Target, " \t") {
		return false
	}
	for _, prefix := range []string{"/snap", "/run", "/sys", "/proc", "/dev", "/boot"} {
		if target == prefix || strings.HasPrefix(target, prefix+"/") {
			return false
		}
	}
	return true
}

// rankedWorkRoots returns writable mounts with the most free space first.
func rankedWorkRoots(mounts []mountSpace) []string {
	best := map[string]uint64{}
	for _, m := range mounts {
		if !workMountOK(m) {
			continue
		}
		target := path.Clean(m.Target)
		if prev, ok := best[target]; ok && prev >= m.Avail {
			continue
		}
		best[target] = m.Avail
	}
	roots := make([]string, 0, len(best))
	for target := range best {
		roots = append(roots, target)
	}
	sort.Slice(roots, func(i, j int) bool {
		if best[roots[i]] == best[roots[j]] {
			return roots[i] < roots[j]
		}
		return best[roots[i]] > best[roots[j]]
	})
	return roots
}

var skipWorkFS = map[string]bool{
	"tmpfs": true, "devtmpfs": true, "squashfs": true, "overlay": true, "aufs": true,
	"ramfs": true, "proc": true, "sysfs": true, "cgroup": true, "cgroup2": true,
	"autofs": true, "devpts": true, "securityfs": true, "pstore": true, "bpf": true,
	"tracefs": true, "debugfs": true, "fusectl": true, "configfs": true, "nsfs": true,
	"efivarfs": true,
}
