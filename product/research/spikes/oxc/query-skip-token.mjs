// biome-plugins/query-skip-token.grit as an oxlint JS plugin: an `enabled`
// beside a `queryFn` in one object literal.
const keyName = (p) =>
  p.type === 'Property' && !p.computed && p.key.type === 'Identifier' && p.key.name;

export default {
  meta: { name: 'oppenheimer' },
  rules: {
    'query-skip-token': {
      create(context) {
        return {
          ObjectExpression(node) {
            const names = node.properties.map(keyName);
            if (!names.includes('queryFn')) return;
            const enabled = node.properties[names.indexOf('enabled')];
            if (!enabled) return;
            context.report({
              node: enabled.value,
              message:
                'Gate a query on a missing input in its `queryFn` (`input ? () => fetch(input) : skipToken`), not with `enabled` beside it; keep the input, undefined included, in the key.',
            });
          },
        };
      },
    },
  },
};
