import { describe, expect, it } from 'vitest';

import {
  buildProgramExampleBlock,
  buildProgramHtmlExampleBlock,
  buildProgramInputBlock,
  buildProgramMessage,
  PROGRAM_SYSTEM_PROMPT,
  PROGRAM_SYSTEM_PROMPT_HTML,
  type ProgramPromptInput,
} from './program-prompt';

describe('program-prompt', () => {
  it('buildProgramExampleBlock stays rows-shaped', () => {
    const block = buildProgramExampleBlock();
    expect(block).toContain('"rows"');
    expect(block).not.toContain('"html"');
  });

  it('buildProgramHtmlExampleBlock is html-shaped, not rows-shaped', () => {
    const block = buildProgramHtmlExampleBlock();
    expect(block).toContain('"html"');
    expect(block).not.toContain('"rows"');
  });

  it('buildProgramInputBlock serializes a rows-mode input', () => {
    const input: ProgramPromptInput = { domain: 'x.edu', subject: 'csci', knownCourseIds: [], rows: [] };
    const block = buildProgramInputBlock(input);
    expect(block).toContain('"rows":[]');
  });

  it('buildProgramInputBlock serializes an html-mode input', () => {
    const input: ProgramPromptInput = { domain: 'x.edu', subject: 'csci', knownCourseIds: [], html: '<table></table>' };
    const block = buildProgramInputBlock(input);
    expect(block).toContain('"html":"<table></table>"');
  });

  it('buildProgramMessage picks the rows-mode example block for a rows input', () => {
    const input: ProgramPromptInput = { domain: 'x.edu', subject: 'csci', knownCourseIds: [], rows: [] };
    const message = buildProgramMessage(input);
    expect(message).toContain(buildProgramExampleBlock());
  });

  it('buildProgramMessage picks the html-mode example block for an html input', () => {
    const input: ProgramPromptInput = { domain: 'x.edu', subject: 'csci', knownCourseIds: [], html: '<table></table>' };
    const message = buildProgramMessage(input);
    expect(message).toContain(buildProgramHtmlExampleBlock());
  });

  it('PROGRAM_SYSTEM_PROMPT documents "rows" as the input field', () => {
    expect(PROGRAM_SYSTEM_PROMPT).toContain('"rows"');
  });

  it('PROGRAM_SYSTEM_PROMPT_HTML documents "html" as the input field, not "rows"', () => {
    expect(PROGRAM_SYSTEM_PROMPT_HTML).toContain('"html"');
    expect(PROGRAM_SYSTEM_PROMPT_HTML).not.toMatch(/"rows":/);
  });

  it('both system prompts agree on the output schema (no drift between modes)', () => {
    const schemaLine = '"requirements": Requirement[]';
    expect(PROGRAM_SYSTEM_PROMPT).toContain(schemaLine);
    expect(PROGRAM_SYSTEM_PROMPT_HTML).toContain(schemaLine);
  });
});
