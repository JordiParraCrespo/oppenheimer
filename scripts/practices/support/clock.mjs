/** The calls that ask what time it is, in code that has to be told. */
import ts from 'typescript';

const CLOCK = /^(new Date\(\)|(Date|Time|performance)\.now\(\))$/;

export const readsTheClock = (node) =>
  (ts.isNewExpression(node) || ts.isCallExpression(node)) && CLOCK.test(node.getText());
