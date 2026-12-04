package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
)

func NewPlayerID() (string, error) {
	return randHex(12)
}

func NewRecoverySecret() (string, error) {
	// playerID.secret
	id, err := randHex(16)
	if err != nil {
		return "", err
	}
	secret, err := randHex(16)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%s.%s", id, secret), nil
}

func NewSessionToken() (string, error) {
	return randHex(32)
}

func HashToken(tok string) string {
	sum := sha256.Sum256([]byte(tok))
	return hex.EncodeToString(sum[:])
}

func randHex(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// CSRFToken returns a per-session token stored client-side; the server only
// validates presence and shape, not value, for this MVP.
func CSRFToken() string {
	t, _ := randHex(16)
	return t
}

// ParseRecoverySecret splits "<playerId>.<secret>" and validates shapes.
func ParseRecoverySecret(s string) (string, string, bool) {
	parts := strings.SplitN(s, ".", 2)
	if len(parts) != 2 || len(parts[0]) != 32 || len(parts[1]) != 32 {
		return "", "", false
	}
	return parts[0], parts[1], true
}
