package sharedfiles

import "testing"

func TestDetectMime(t *testing.T) {
	ole := []byte{0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0}
	zip := []byte{'P', 'K', 3, 4, 0, 0}
	cases := []struct {
		name string
		data []byte
		ok   bool
	}{
		{"a.pdf", []byte("%PDF-1.7 rest"), true},
		{"a.pdf", []byte("not a pdf"), false},
		{"a.png", []byte{0x89, 'P', 'N', 'G', 13, 10, 26, 10}, true},
		{"a.jpg", []byte{0xff, 0xd8, 0xff, 0xe0}, true},
		{"a.gif", []byte("GIF89a"), true},
		{"a.webp", []byte("RIFF\x00\x00\x00\x00WEBP"), true},
		{"a.doc", ole, true},
		{"a.xls", ole, true},
		{"a.ppt", ole, true},
		{"a.docx", zip, true},
		{"a.xlsx", zip, true},
		{"a.pptx", zip, true},
		{"a.docx", []byte("%PDF-1.7"), false},
		{"a.exe", []byte{'M', 'Z'}, false},
		{"a.zip", zip, false},
		{"a.pdf", nil, false},
		{"a.pdf", make([]byte, MaxSize+1), false},
	}
	for _, c := range cases {
		if _, ok := DetectMime(c.name, c.data); ok != c.ok {
			t.Errorf("DetectMime(%q) ok=%v, want %v", c.name, ok, c.ok)
		}
	}
}

func TestMetaValidate(t *testing.T) {
	id := "123e4567-e89b-12d3-a456-426614174000"
	good := Meta{Title: " جزوه ", ClassIDs: []string{id, id}}
	if err := good.validate(); err != nil || len(good.ClassIDs) != 1 {
		t.Fatalf("good meta: %v %+v", err, good)
	}
	for _, bad := range []Meta{
		{Title: "", ClassIDs: []string{id}},
		{Title: "x"},
		{Title: "x", ClassIDs: []string{"nope"}},
	} {
		if err := bad.validate(); err == nil {
			t.Errorf("bad meta accepted: %+v", bad)
		}
	}
}
