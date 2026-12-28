// Package config reads the environment the runner was started from.
package config

import "os"

// Shell is the variables named that the shell this process was started from
// has set.
func Shell(names []string) map[string]string {
	set := map[string]string{}
	for _, name := range names {
		if value, ok := os.LookupEnv(name); ok {
			set[name] = value
		}
	}
	return set
}
