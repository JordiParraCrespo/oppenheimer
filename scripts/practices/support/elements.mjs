/** What markup is made of, and what a name in it stands for. */
import ts from 'typescript';
import { propertyOf } from './statements.mjs';

export const isElement = (node) => ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node);

/** The tag that opens an element, with its attributes. */
export const tagOf = (element) => element.openingElement ?? element;

export const nameOf = (tag) => tag.tagName.getText();

/** What an attribute of a tag is set to: `"flex"`, or `{…}` with its braces. */
export const attributeOf = (tag, name) => propertyOf(tag.attributes, name)?.initializer;

/** What the closest `const` of the file gives a name; undefined where it is a parameter, a state or an import. */
export function constOf(identifier) {
  for (let node = identifier.parent; node; node = node.parent) {
    const declared = (node.statements ?? [])
      .filter(ts.isVariableStatement)
      .flatMap(({ declarationList }) => declarationList.declarations)
      .find(({ name }) => ts.isIdentifier(name) && name.text === identifier.text);
    if (declared) return declared.initializer;
  }
  return undefined;
}
