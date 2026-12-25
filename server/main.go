// The native viewer needs a supervised process but no host permissions.
package main

import "github.com/kdlbs/kandev/pluginsdk"

func main() {
	pluginsdk.Serve(&pluginsdk.UnimplementedPlugin{})
}
