// The converter runs in its own restricted container without database credentials.
package main

import (
	"bytes"
	"context"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
)

func main() {
	slots := make(chan struct{}, 1)
	mux := http.NewServeMux()
	mux.HandleFunc("POST /convert", func(w http.ResponseWriter, r *http.Request) {
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		default:
			http.Error(w, "busy", 429)
			return
		}
		data, e := io.ReadAll(http.MaxBytesReader(w, r.Body, 8<<20))
		if e != nil || (!bytes.HasPrefix(data, []byte{0xd0, 0xcf, 0x11, 0xe0}) && !bytes.HasPrefix(data, []byte("{\\rtf"))) {
			http.Error(w, "invalid doc", 422)
			return
		}
		dir, e := os.MkdirTemp("", "word-convert-")
		if e != nil {
			http.Error(w, "unavailable", 503)
			return
		}
		defer os.RemoveAll(dir)
		input := filepath.Join(dir, "document.doc")
		if e = os.WriteFile(input, data, 0600); e != nil {
			http.Error(w, "unavailable", 503)
			return
		}
		profile := filepath.Join(dir, "profile")
		if e = os.MkdirAll(filepath.Join(profile, "user"), 0700); e != nil {
			http.Error(w, "unavailable", 503)
			return
		}
		config := `<?xml version="1.0"?><oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item></oor:items>`
		if e = os.WriteFile(filepath.Join(profile, "user", "registrymodifications.xcu"), []byte(config), 0600); e != nil {
			http.Error(w, "unavailable", 503)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 25*time.Second)
		defer cancel()
		cmd := exec.CommandContext(ctx, "libreoffice", "-env:UserInstallation=file://"+profile, "--headless", "--nologo", "--nodefault", "--nolockcheck", "--norestore", "--convert-to", "docx:Office Open XML Text", "--outdir", dir, input)
		cmd.Env = append(os.Environ(), "HOME="+dir, "XDG_CACHE_HOME="+dir, "SAL_USE_VCLPLUGIN=svp")
		cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
		cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
		cmd.WaitDelay = time.Second
		if e = cmd.Run(); e != nil {
			http.Error(w, "conversion failed", 422)
			return
		}
		out, e := os.Open(filepath.Join(dir, "document.docx"))
		if e != nil {
			http.Error(w, "conversion failed", 422)
			return
		}
		defer out.Close()
		result, e := io.ReadAll(io.LimitReader(out, (8<<20)+1))
		if e != nil || len(result) > 8<<20 {
			http.Error(w, "document too large", 422)
			return
		}
		w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
		w.Header().Set("Cache-Control", "no-store")
		w.Write(result)
	})
	srv := http.Server{Addr: ":8090", Handler: mux, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 30 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
