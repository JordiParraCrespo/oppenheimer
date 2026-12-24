# Contributor entrypoints. package.json mirrors the CI-relevant ones by
# calling `go` directly, because the CI runners have no make.
GO      ?= go
VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)
LDFLAGS := -s -w -X main.version=$(VERSION)

.PHONY: build dev run lint test test-race fuzz vet tidy clean release

build:
	CGO_ENABLED=0 $(GO) build -trimpath -ldflags "$(LDFLAGS)" -o dist/runner ./cmd/runner

dev run:
	$(GO) run ./cmd/runner serve

lint:
	golangci-lint run ./...

vet:
	$(GO) vet ./...

test:
	$(GO) test -count=1 ./...

# What `pnpm ci:local` runs where there is a C compiler, which the race
# detector needs.
test-race:
	CGO_ENABLED=1 $(GO) test -race -count=1 ./...

# `go test` replays the seeds; this searches for new inputs, one target at a
# time because `-fuzz` takes one. A failure is written to the package's
# testdata/fuzz, to be committed with its fix.
FUZZTIME ?= 1m
fuzz:
	@set -e; grep -rl --include='*_test.go' '^func Fuzz' internal | while read -r file; do \
		for name in $$(sed -n 's/^func \(Fuzz[A-Za-z]*\).*/\1/p' "$$file"); do \
			$(GO) test -run='^$$' -fuzz="^$$name$$" -fuzztime=$(FUZZTIME) "./$$(dirname "$$file")"; \
		done; \
	done

tidy:
	$(GO) mod tidy

clean:
	rm -rf dist

# Cross-compile every supported target and write the release manifest; see
# scripts/runner/release.sh for the signing step, which stays offline. Needs
# RELEASE_PUBLIC_KEYS and RELEASE_BASE_URL in the environment.
release:
	../../scripts/runner/release.sh $(VERSION)
