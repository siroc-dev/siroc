package backup

import "testing"

func TestWorkdirFromRoot(t *testing.T) {
	if workdirFromRoot("/") != "/siroc-tmp" {
		t.Fatal(workdirFromRoot("/"))
	}
	if workdirFromRoot("/mnt/data/") != "/mnt/data/siroc-tmp" {
		t.Fatal(workdirFromRoot("/mnt/data/"))
	}
	if workdirFromRoot("") != "" || workdirFromRoot("../etc") != "" {
		t.Fatal("rejected root")
	}
}

func TestRankedWorkRoots(t *testing.T) {
	roots := rankedWorkRoots([]mountSpace{
		{Target: "/", FS: "ext4", Avail: 10},
		{Target: "/home", FS: "ext4", Avail: 100},
		{Target: "/run", FS: "tmpfs", Avail: 1000},
		{Target: "/mnt/data", FS: "xfs", Avail: 50},
		{Target: "/snap/core", FS: "squashfs", Avail: 9999},
		{Target: "/boot", FS: "ext4", Avail: 80},
		{Target: "/mnt/ro", FS: "ext4", Avail: 500, ReadOnly: true},
		{Target: "/home", FS: "ext4", Avail: 40},
	})
	want := []string{"/home", "/mnt/data", "/"}
	if len(roots) != len(want) {
		t.Fatalf("%v", roots)
	}
	for i := range want {
		if roots[i] != want[i] {
			t.Fatalf("%v", roots)
		}
	}
}
