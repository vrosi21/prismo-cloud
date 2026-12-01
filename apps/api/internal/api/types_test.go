package api

import (
	"testing"

	"prismocloud/internal/store"
)

func TestCheckType(t *testing.T) {
	ok := store.ItemType{Key: "lab-call", Name: "lab call", Color: ip(5), Style: "dot", Chapter: "Labs"}
	if bad := checkType(&ok); bad != "" {
		t.Fatalf("a good type refused: %s", bad)
	}
	for name, ty := range map[string]store.ItemType{
		"upper case key": {Key: "Lab", Name: "lab", Style: "bar"},
		"no name":        {Key: "lab", Name: "  ", Style: "bar"},
		"bad colour":     {Key: "lab", Name: "lab", Style: "bar", Color: ip(9)},
		"bad style":      {Key: "lab", Name: "lab", Style: "stripes"},
	} {
		if checkType(&ty) == "" {
			t.Errorf("%s: accepted", name)
		}
	}
	for _, d := range defaultTypes {
		if bad := checkType(&d); bad != "" {
			t.Errorf("default %q is not valid: %s", d.Key, bad)
		}
	}
}
