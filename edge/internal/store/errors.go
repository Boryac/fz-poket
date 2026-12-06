package store

import "errors"

var (
	// ErrNotFound is returned when a row does not exist.
	ErrNotFound = errors.New("not found")
	// ErrAlreadySettled is returned when a pack's cards are already settled.
	ErrAlreadySettled = errors.New("already settled")
	// ErrAlreadyOpened is returned when a pack is already opened.
	ErrAlreadyOpened = errors.New("already opened")
	// ErrDailyExhausted is returned when the daily cap is reached.
	ErrDailyExhausted = errors.New("daily limit reached")
	// ErrNotEnoughDust is returned when dust is insufficient.
	ErrNotEnoughDust = errors.New("not enough dust")
	// ErrAlreadyOwned is returned when the player already owns the card.
	ErrAlreadyOwned = errors.New("already owned")
	// ErrLastCopy is returned when decomposing would remove the last copy.
	ErrLastCopy = errors.New("last copy")
	// ErrNoDuplicate is returned when a card has no duplicate copy to decompose.
	ErrNoDuplicate = errors.New("no duplicate")
	// ErrCardLocked is returned when a copy is reserved by a live battle.
	ErrCardLocked = errors.New("card locked in battle")
)
