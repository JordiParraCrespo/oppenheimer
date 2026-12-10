// Package batch splits an ordered list into batches a frame can carry.
package batch

// Split splits items, in order, into batches of at most maxCount whose sizes,
// as size measures them, add up to at most maxBytes. One item larger than
// maxBytes on its own still goes, alone, so nothing is held back forever.
func Split[T any](items []T, maxCount, maxBytes int, size func(T) int) [][]T {
	var batches [][]T
	var current []T
	total := 0
	for _, item := range items {
		n := size(item)
		if len(current) > 0 && (len(current) == maxCount || total+n > maxBytes) {
			batches = append(batches, current)
			current, total = nil, 0
		}
		current = append(current, item)
		total += n
	}
	if len(current) > 0 {
		batches = append(batches, current)
	}
	return batches
}
