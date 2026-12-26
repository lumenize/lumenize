/** How a skill is listed for an app's agent, from the top of its `SKILL.md`. A parser of text, so it
 *  needs no running system. */
import { describe, expect, it } from 'vitest';
import { skillLine } from '../src/app-agent';

const path = 'skills/add-a-recipe/SKILL.md';
const line = (top: string): string => skillLine({ path, text: `---\n${top}\n---\n\nname: not-this\ndescription: Nor this.\n` });

describe('skillLine', () => {
  it.each([
    ['on one line', 'name: add-a-recipe\ndescription: Turns a recipe into one in the app.'],
    ['in either order, beside other fields', 'description: Turns a recipe into one in the app.\nlicense: MIT\nname: add-a-recipe'],
    ['quoted', 'name: "add-a-recipe"\ndescription: \'Turns a recipe into one in the app.\''],
    ['over indented lines', 'name: add-a-recipe\ndescription: Turns a recipe\n  into one\n  in the app.\nlicense: MIT'],
    ['folded', 'name: add-a-recipe\ndescription: >-\n  Turns a recipe into one\n  in the app.'],
    ['with Windows line ends', 'name: add-a-recipe\r\ndescription: Turns a recipe into one in the app.\r'],
  ])('reads a name and a description %s', (_, top) => {
    expect(line(top)).toBe(`- add-a-recipe — Turns a recipe into one in the app. (${path})`);
  });

  it.each([['no name', 'description: Turns a recipe.'], ['no description', 'name: add-a-recipe'], ['an empty description', 'name: add-a-recipe\ndescription:'], ['nothing', '']])(
    'is the path alone where the file has %s', (_, top) => { expect(line(top)).toBe(`- ${path}`); });

  it('is the path alone where the file has no top', () => {
    expect(skillLine({ path, text: 'name: add-a-recipe\ndescription: Turns a recipe.' })).toBe(`- ${path}`);
  });
});
