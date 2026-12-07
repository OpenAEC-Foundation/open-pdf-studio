// Derived from Mozilla PDF.js, Copyright Mozilla Foundation, Apache-2.0.
// https://www.apache.org/licenses/LICENSE-2.0
// #1354: hoist shared values before either branch. PDF.js #22418 (proposal, qualified locally).
import { exactBackport } from './pdfjs-exact-backport.mjs';

const REPLACEMENTS = [
  [
    `  LOAD_TMP: 40
};`,
    `  LOAD_TMP: 40,
  STORE_TMP: 41
};`
  ],
  [
    `  _compileTernary(node) {
    if (!this._compileNode(node.cond)) {`,
    `  _hoistSharedNodes(node) {
    if (this._tmpMap.has(node)) {
      return true;
    }
    switch (node.type) {
      case PS_NODE.unary:
        if (!this._hoistSharedNodes(node.operand)) {
          return false;
        }
        break;
      case PS_NODE.binary:
        if (
          !this._hoistSharedNodes(node.second) ||
          !this._hoistSharedNodes(node.first)
        ) {
          return false;
        }
        break;
      case PS_NODE.ternary:
        if (
          !this._hoistSharedNodes(node.cond) ||
          !this._hoistSharedNodes(node.then) ||
          !this._hoistSharedNodes(node.otherwise)
        ) {
          return false;
        }
        break;
    }
    if (!node.shared) {
      return true;
    }
    if (!this._compileNodeImpl(node)) {
      return false;
    }
    const slot = this._nextTmp++;
    this._tmpMap.set(node, slot);
    this.ir.push(OP.STORE_TMP, slot);
    return true;
  }

  _compileTernary(node) {
    if (!this._hoistSharedNodes(node.then) || !this._hoistSharedNodes(node.otherwise) || !this._compileNode(node.cond)) {`
  ],
  [
    `        case OP.LOAD_TMP:
          stack[sp++] = tmp[ir[ip++] | 0];
          break;`,
    `        case OP.LOAD_TMP:
          stack[sp++] = tmp[ir[ip++] | 0];
          break;
        case OP.STORE_TMP:
          tmp[ir[ip++] | 0] = stack[--sp];
          break;`
  ],
  [
    `  _compileNodeAsBoolI32(node) {
    if (node.type === PS_NODE.binary) {`,
    `  _compileNodeAsBoolI32(node) {
    if (node.type === PS_NODE.binary && !node.shared) {`
  ],
  [
    `    if (node.type === PS_NODE.unary && node.op === TOKEN.not && node.valueType === PS_VALUE_TYPE.boolean) {`,
    `    if (node.type === PS_NODE.unary && !node.shared && node.op === TOKEN.not && node.valueType === PS_VALUE_TYPE.boolean) {`
  ],
  [
    `  _compileTernaryNode(node) {
    if (!this._compileNodeAsBoolI32(node.cond)) {`,
    `  _hoistSharedNodes(node) {
    if (this._sharedLocals.has(node)) {
      return true;
    }
    switch (node.type) {
      case PS_NODE.unary:
        if (!this._hoistSharedNodes(node.operand)) {
          return false;
        }
        break;
      case PS_NODE.binary:
        if (
          !this._hoistSharedNodes(node.second) ||
          !this._hoistSharedNodes(node.first)
        ) {
          return false;
        }
        break;
      case PS_NODE.ternary:
        if (
          !this._hoistSharedNodes(node.cond) ||
          !this._hoistSharedNodes(node.then) ||
          !this._hoistSharedNodes(node.otherwise)
        ) {
          return false;
        }
        break;
    }
    if (!node.shared) {
      return true;
    }
    if (!this._compileNodeImpl(node)) {
      return false;
    }
    const local = this._allocLocal();
    // None of the uses of the node has been compiled yet.
    this._sharedLocals.set(node, { local, remaining: node.sharedCount });
    this._emitLocalSet(local);
    return true;
  }

  _compileTernaryNode(node) {
    if (!this._hoistSharedNodes(node.then) || !this._hoistSharedNodes(node.otherwise) || !this._compileNodeAsBoolI32(node.cond)) {`
  ]
];

export function patchPostscriptShared(source) {
  return exactBackport(source, REPLACEMENTS, "pdfjs-postscript-shared");
}
