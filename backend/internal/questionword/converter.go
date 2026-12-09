package questionword

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"time"
)

type HTTPConverter struct{ URL string }

func (c HTTPConverter) Convert(ctx context.Context, data []byte) ([]byte, error) {
	if len(data) > 8<<20 {
		return nil, Invalid
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	r, e := http.NewRequestWithContext(ctx, "POST", c.URL, bytes.NewReader(data))
	if e != nil {
		return nil, Invalid
	}
	r.Header.Set("Content-Type", "application/msword")
	client := http.Client{Timeout: 30 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, e := client.Do(r)
	if e != nil {
		return nil, fmt.Errorf("%w: سرویس تبدیل doc در دسترس نیست؛ فایل را به docx ذخیره کنید", Invalid)
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return nil, fmt.Errorf("%w: تبدیل doc موفق نبود؛ فایل را بررسی یا به docx ذخیره کنید", Invalid)
	}
	out, e := io.ReadAll(io.LimitReader(response.Body, (8<<20)+1))
	if e != nil || len(out) > 8<<20 {
		return nil, Invalid
	}
	return out, nil
}
