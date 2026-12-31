package chat

import (
	"encoding/base64"
	"encoding/json"
	"image"
	"strings"
)

// ImageRef names an image of a conversation in its entry, for the console to
// ask for its preview when it draws it: the byte offset its line starts at and
// its place among that line's images.
type ImageRef struct {
	At    int64 `json:"at"`
	Index int   `json:"index"`
}

// NameImages names each image of blocks, those of the line that starts at at. One
// no preview can be made of (a format the standard library does not read) is
// left without a name, as WithPreviews leaves it without a preview.
func NameImages(blocks []Block, at int64) {
	index := 0
	for i := range blocks {
		refs := blocks[i].refs()
		for n, source := range blocks[i].Sources {
			if canPreview(source) {
				*refs[n] = &ImageRef{At: at, Index: index}
			}
			index++
		}
	}
}

// LineImages is the sources of the images of one line's blocks, in the order
// NameImages numbers them.
func LineImages(blocks []Block) []json.RawMessage {
	var sources []json.RawMessage
	for _, block := range blocks {
		sources = append(sources, block.Sources...)
	}
	return sources
}

// refs are where the names of the block's images go, as Slots are where their
// previews do.
func (b *Block) refs() []**ImageRef {
	if b.Type == "image" {
		return []**ImageRef{&b.Ref}
	}
	refs := make([]**ImageRef, len(b.Images))
	for i := range b.Images {
		refs[i] = &b.Images[i].Ref
	}
	return refs
}

// canPreview is whether PreviewImage would make a preview of an image, read
// off its first bytes without decoding it.
func canPreview(raw json.RawMessage) bool {
	data, ok := base64Of(raw)
	if !ok {
		return false
	}
	config, _, err := image.DecodeConfig(base64.NewDecoder(base64.StdEncoding, strings.NewReader(data)))
	return err == nil && previewable(config)
}
