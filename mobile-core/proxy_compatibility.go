package mobilecore

import "go.yaml.in/yaml/v3"

// REALITY interprets short IDs as hex strings. The YAML AST still carries the
// original spelling, including zeroes that a numeric decode would discard.
func normalizeRealityShortIDs(node *yaml.Node) {
	if node.Kind == yaml.MappingNode {
		for i := 0; i < len(node.Content); i += 2 {
			if node.Content[i].Value != "reality-opts" {
				continue
			}
			options := node.Content[i+1]
			if options.Kind == yaml.AliasNode {
				options = options.Alias
			}
			if options == nil || options.Kind != yaml.MappingNode {
				continue
			}
			for j := 0; j < len(options.Content); j += 2 {
				if options.Content[j].Value == "short-id" {
					shortID := options.Content[j+1]
					if shortID.Kind == yaml.ScalarNode && (shortID.Tag == "!!int" || shortID.Tag == "!!float") {
						shortID.Tag = "!!str"
					}
				}
			}
		}
	}
	for _, child := range node.Content {
		normalizeRealityShortIDs(child)
	}
}
