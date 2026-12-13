//go:build linux

package backup

import (
	"bufio"
	"os"
	"strings"
	"syscall"
)

const backupWorkFallback = "/var/backups/siroc/.work"

// workDir is where a backup writes its archive before moving or uploading it.
// The mount with the most free space is used, so a small /var does not stop the job.
func workDir() string {
	for _, root := range rankedWorkRoots(readMountSpace()) {
		dir := workdirFromRoot(root)
		if dir == "" {
			continue
		}
		if err := os.MkdirAll(dir, 0750); err == nil {
			return dir
		}
	}
	_ = os.MkdirAll(backupWorkFallback, 0750)
	return backupWorkFallback
}

func readMountSpace() []mountSpace {
	f, err := os.Open("/proc/mounts")
	if err != nil {
		return nil
	}
	defer f.Close()
	var out []mountSpace
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		fields := strings.Fields(sc.Text())
		if len(fields) < 3 {
			continue
		}
		target, fs := fields[1], fields[2]
		var s syscall.Statfs_t
		if err := syscall.Statfs(target, &s); err != nil || s.Bsize <= 0 {
			continue
		}
		readOnly := false
		if len(fields) >= 4 {
			readOnly = strings.Contains(","+fields[3]+",", ",ro,")
		}
		out = append(out, mountSpace{
			Target:   target,
			FS:       fs,
			Avail:    s.Bavail * uint64(s.Bsize),
			ReadOnly: readOnly,
		})
	}
	return out
}
