package classroom

import (
	"bytes"
	"image"
	"image/png"
	"testing"
)

func TestPrivateAttachmentFormats(t *testing.T) {
	var b bytes.Buffer
	if e := png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 2, 2))); e != nil {
		t.Fatal(e)
	}
	for _, tc := range []struct {
		name  string
		data  []byte
		valid bool
	}{{"اثر.png", b.Bytes(), true}, {"راهنما.txt", []byte("متن فارسی"), true}, {"../اثر.txt", []byte("text"), false}, {"script.html", []byte("<script>1</script>"), false}, {"bad.pdf", []byte("not pdf"), false}, {"bad.png", []byte("no"), false}, {"large.txt", bytes.Repeat([]byte("x"), (10<<20)+1), false}} {
		_, e := fileType(tc.name, tc.data)
		if (e == nil) != tc.valid {
			t.Fatal(tc.name, e)
		}
	}
}
