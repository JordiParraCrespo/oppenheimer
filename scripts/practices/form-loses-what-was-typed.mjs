/**
 * React Hook Form answers a change in `values` with a reset: a refetch that brings
 * one while somebody types puts the stored text back over theirs.
 */
import { isClient, isProduction } from './support/paths.mjs';
import { calledName, namesIn, spelledOut } from './support/statements.mjs';

const KEEPS = /\bKEEP_TYPED\b|\bkeepDirtyValues: true\b/;

const optionOf = (call, name) =>
  call.arguments[0]?.properties?.find((property) => property.name?.getText() === name);

export default {
  rule: '.agents/rules/forms.md#A form over a stored record',
  fix: 'Give it `resetOptions: KEEP_TYPED`, as `apps/web/src/features/tasks/forms/milestone-form.tsx` does, or `useLiveValues` where one field limits another. A form that opens once on a copy takes it as `defaultValues`.',
  reads: (path) => isClient(path) && isProduction(path),
  on: {
    CallExpression(call, { source, hit }) {
      if (calledName(call) !== 'useForm') return;
      const values = optionOf(call, 'values');
      const reset = optionOf(call, 'resetOptions');
      const says = reset ? spelledOut(reset, namesIn(source)) : [];
      if (values && !says.some((node) => KEEPS.test(node.getText()))) {
        hit(values, '`values` that change put the record back over what was typed');
      }
    },
  },
};
