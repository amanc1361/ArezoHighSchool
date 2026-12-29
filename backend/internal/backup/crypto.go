package backup

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"io"
	"os"
	"strings"
)

// Encrypted backup format (v1), written instead of a plain .tar.gz while
// keeping the same file name so listing/download/upload keep working:
//
//	header: magic "AREZO-BACKUP-ENC" | version(1) | chunkSize uint32 BE |
//	        noncePrefix(8 random bytes)
//	record: length uint32 BE (high bit set on the final record) |
//	        AES-256-GCM ciphertext (plaintext chunk + 16-byte tag)
//
// Each chunk uses nonce = noncePrefix||uint32(chunk index) and
// AAD = header||uint64(chunk index)||final flag, so tampering, truncation
// (the final empty record is mandatory), reordering, duplication and
// trailing garbage are all detected on restore/upload verification.
// Chunking keeps memory bounded for multi-gigabyte archives.
//
// The encryption key is derived from the existing SMS_MASTER_KEY
// (base64-encoded 32 bytes, same env pattern as mobile/onlineclass) with
// HMAC-SHA256 domain separation, so backup encryption never shares a raw
// key with SMS/online-class secret encryption. Losing or changing
// SMS_MASTER_KEY makes encrypted backups unrestorable.
const (
	encMagic      = "AREZO-BACKUP-ENC" // 16 bytes
	encVersion    = 1
	encChunkSize  = 1 << 20
	encMaxChunk   = 16 << 20
	encHeaderSize = 16 + 1 + 4 + 8
	encFinalFlag  = 1 << 31
)

// Integrity is returned when an archive fails authentication/checksum
// verification: it was tampered with, is corrupt/truncated, or was created
// under a different master key. Nothing is restored in that case.
var Integrity = errors.New("یکپارچگی فایل پشتیبان تأیید نشد؛ فایل دستکاری شده یا خراب است، یا کلید اصلی (SMS_MASTER_KEY) با زمان ساخت پشتیبان یکی نیست. بازیابی انجام نشد.")

// LegacyWarning is surfaced when an old, unencrypted backup is uploaded or
// restored. Such backups remain restorable for backward compatibility.
const LegacyWarning = "این پشتیبان قدیمی و بدون رمزنگاری است؛ بازیابی آن ممکن است، اما فایل آن داده‌ها را بدون رمز نگه می‌دارد. پس از بازیابی یک پشتیبان تازهٔ رمزنگاری‌شده بگیرید و نسخهٔ قدیمیِ بدون رمز را حذف کنید."

var errNoMasterKey = fail("کلید اصلی (SMS_MASTER_KEY) تنظیم نیست یا معتبر نیست؛ پشتیبان رمزنگاری‌شده ساخته یا بازیابی نمی‌شود. همان کلید همیشگیِ ۳۲ بایتی (base64) را در .env نگه دارید؛ بدون آن پشتیبان‌های رمزنگاری‌شده قابل بازیابی نیستند.",
	errors.New("SMS_MASTER_KEY must be 32 base64-encoded bytes"))

// parseMasterKey follows the existing env pattern (mobile.New): base64 of
// exactly 32 bytes.
func parseMasterKey(encoded string) ([]byte, error) {
	key, err := base64.StdEncoding.DecodeString(strings.TrimSpace(encoded))
	if err != nil || len(key) != 32 {
		return nil, errNoMasterKey
	}
	return key, nil
}

func (s *Service) encryptionReady() bool { return len(s.masterKey) == 32 }

// backupAEAD derives the domain-separated backup key from the master key.
func (s *Service) backupAEAD() (cipher.AEAD, error) {
	if !s.encryptionReady() {
		return nil, errNoMasterKey
	}
	mac := hmac.New(sha256.New, s.masterKey)
	mac.Write([]byte("arezo-backup-encryption-v1"))
	block, err := aes.NewCipher(mac.Sum(nil))
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

func encAAD(header []byte, index uint32, final bool) []byte {
	aad := make([]byte, 0, len(header)+9)
	aad = append(aad, header...)
	var b [8]byte
	binary.BigEndian.PutUint64(b[:], uint64(index))
	aad = append(aad, b[:]...)
	if final {
		aad = append(aad, 1)
	} else {
		aad = append(aad, 0)
	}
	return aad
}

func encNonce(prefix []byte, index uint32) []byte {
	nonce := make([]byte, 0, 12)
	nonce = append(nonce, prefix...)
	var b [4]byte
	binary.BigEndian.PutUint32(b[:], index)
	return append(nonce, b[:]...)
}

type encryptWriter struct {
	w      io.Writer
	gcm    cipher.AEAD
	header []byte
	prefix []byte
	chunk  int
	buf    []byte
	index  uint32
	err    error
	closed bool
}

func newEncryptWriter(w io.Writer, gcm cipher.AEAD, chunk int) (*encryptWriter, error) {
	prefix := make([]byte, 8)
	if _, err := rand.Read(prefix); err != nil {
		return nil, err
	}
	header := make([]byte, 0, encHeaderSize)
	header = append(header, encMagic...)
	header = append(header, encVersion)
	var b [4]byte
	binary.BigEndian.PutUint32(b[:], uint32(chunk))
	header = append(header, b[:]...)
	header = append(header, prefix...)
	if _, err := w.Write(header); err != nil {
		return nil, err
	}
	return &encryptWriter{w: w, gcm: gcm, header: header, prefix: prefix, chunk: chunk}, nil
}

func (e *encryptWriter) seal(plain []byte, final bool) error {
	if e.index == ^uint32(0) {
		return errors.New("backup too large for encrypted format")
	}
	ct := e.gcm.Seal(nil, encNonce(e.prefix, e.index), plain, encAAD(e.header, e.index, final))
	length := uint32(len(ct))
	if final {
		length |= encFinalFlag
	}
	var b [4]byte
	binary.BigEndian.PutUint32(b[:], length)
	if _, err := e.w.Write(b[:]); err != nil {
		return err
	}
	if _, err := e.w.Write(ct); err != nil {
		return err
	}
	e.index++
	return nil
}

func (e *encryptWriter) Write(p []byte) (int, error) {
	if e.err != nil {
		return 0, e.err
	}
	if e.closed {
		return 0, errors.New("write to closed encryptWriter")
	}
	n := len(p)
	e.buf = append(e.buf, p...)
	for len(e.buf) >= e.chunk {
		if err := e.seal(e.buf[:e.chunk], false); err != nil {
			e.err = err
			return 0, err
		}
		e.buf = append(e.buf[:0], e.buf[e.chunk:]...)
	}
	return n, nil
}

// Close flushes the buffered tail and writes the mandatory final record;
// a truncated archive missing it fails verification on restore.
func (e *encryptWriter) Close() error {
	if e.closed {
		return e.err
	}
	e.closed = true
	if e.err != nil {
		return e.err
	}
	if len(e.buf) > 0 {
		if err := e.seal(e.buf, false); err != nil {
			e.err = err
			return err
		}
		e.buf = nil
	}
	e.err = e.seal(nil, true)
	return e.err
}

type decryptReader struct {
	r      io.Reader
	gcm    cipher.AEAD
	header []byte
	prefix []byte
	chunk  int
	index  uint32
	plain  []byte
	off    int
	done   bool
	err    error
}

func newDecryptReader(r io.Reader, gcm cipher.AEAD) (*decryptReader, error) {
	header := make([]byte, encHeaderSize)
	if _, err := io.ReadFull(r, header); err != nil {
		return nil, Integrity
	}
	if string(header[:len(encMagic)]) != encMagic || header[len(encMagic)] != encVersion {
		return nil, Integrity
	}
	chunk := int(binary.BigEndian.Uint32(header[len(encMagic)+1:]))
	if chunk <= 0 || chunk > encMaxChunk {
		return nil, Integrity
	}
	return &decryptReader{r: r, gcm: gcm, header: header, prefix: header[encHeaderSize-8:], chunk: chunk}, nil
}

func (d *decryptReader) Read(p []byte) (int, error) {
	for d.off >= len(d.plain) {
		if d.err != nil {
			return 0, d.err
		}
		if d.done {
			return 0, io.EOF
		}
		if err := d.next(); err != nil {
			d.err = err
			return 0, err
		}
	}
	n := copy(p, d.plain[d.off:])
	d.off += n
	return n, nil
}

func (d *decryptReader) next() error {
	var b [4]byte
	if _, err := io.ReadFull(d.r, b[:]); err != nil {
		return Integrity // truncated: final record never arrived
	}
	length := binary.BigEndian.Uint32(b[:])
	final := length&encFinalFlag != 0
	length &^= encFinalFlag
	if length < uint32(d.gcm.Overhead()) || length > uint32(d.chunk+d.gcm.Overhead()) {
		return Integrity
	}
	ct := make([]byte, length)
	if _, err := io.ReadFull(d.r, ct); err != nil {
		return Integrity
	}
	plain, err := d.gcm.Open(nil, encNonce(d.prefix, d.index), ct, encAAD(d.header, d.index, final))
	if err != nil {
		return Integrity // tampered, reordered, or wrong master key
	}
	d.index++
	if final {
		if len(plain) != 0 {
			return Integrity
		}
		// Nothing may follow the final record.
		var extra [1]byte
		if n, _ := d.r.Read(extra[:]); n > 0 {
			return Integrity
		}
		d.done = true
		d.plain, d.off = nil, 0
		return nil
	}
	if len(plain) == 0 {
		return Integrity
	}
	d.plain, d.off = plain, 0
	return nil
}

// isEncryptedFile sniffs the format magic; metadata alone is never trusted
// to decide whether an archive is encrypted.
func isEncryptedFile(path string) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	magic := make([]byte, len(encMagic))
	_, err = io.ReadFull(f, magic)
	return err == nil && string(magic) == encMagic
}

// openArchive returns the plaintext tar.gz stream for an archive: decrypted
// (and authenticated chunk by chunk) for new backups, or the raw file with
// LegacyWarning for old unencrypted backups.
func (s *Service) openArchive(path string) (io.ReadCloser, bool, string, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, false, "", err
	}
	magic := make([]byte, len(encMagic))
	n, _ := io.ReadFull(f, magic)
	if n == len(encMagic) && string(magic) == encMagic {
		gcm, err := s.backupAEAD()
		if err != nil {
			f.Close()
			return nil, true, "", err
		}
		if _, err := f.Seek(0, io.SeekStart); err != nil {
			f.Close()
			return nil, true, "", err
		}
		dec, err := newDecryptReader(f, gcm)
		if err != nil {
			f.Close()
			return nil, true, "", err
		}
		return &decryptCloser{Reader: dec, f: f}, true, "", nil
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		f.Close()
		return nil, false, "", err
	}
	return f, false, LegacyWarning, nil
}

type decryptCloser struct {
	io.Reader
	f *os.File
}

func (d *decryptCloser) Close() error { return d.f.Close() }
