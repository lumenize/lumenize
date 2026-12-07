import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * @typedef {Object} CheckExamplesOptions
 * @property {boolean} [strict] - Use strict (exact) matching for all code blocks
 * @property {string[]} [include] - File patterns to include
 * @property {string[]} [exclude] - File patterns to exclude
 * @property {boolean} [reportMode] - If true, only report skip-check counts (don't verify)
 */

/**
 * @typedef {Object} CodeBlock
 * @property {string} code - The code content
 * @property {string} lang - Language identifier (typescript, javascript, etc)
 * @property {string} filePath - Path to the .mdx file
 * @property {number} lineNumber - Line number where code block starts
 * @property {string} annotation - Annotation string from fence or comment
 * @property {string} [testPath] - Path to test file to check against
 * @property {boolean} [strict] - Whether to use strict matching for this block
 */

/**
 * @typedef {Object} SkipCheckInfo
 * @property {string} filePath - Path to the .mdx file
 * @property {number} lineNumber - Line number where code block starts
 * @property {string} lang - Language identifier
 * @property {boolean} approved - Whether it has @skip-check-approved vs @skip-check
 * @property {string} [reason] - Reason provided for @skip-check-approved
 */

/**
 * @typedef {Object} VerificationError
 * @property {string} mdxFile - Path to .mdx file with error
 * @property {number} lineNumber - Line number of code block
 * @property {string} code - Code that failed verification
 * @property {string} testPath - Path to test file
 * @property {string} message - Error message
 */

/**
 * Normalize TypeScript/JavaScript code for comparison:
 * Remove imports, comments, type parameters, and collapse whitespace
 * Supports // ... and /* ... * / as wildcards to skip intervening code
 * @param {string} code - Code to normalize
 * @returns {string} Normalized code
 */
function normalizeCode(code) {
  return code
    // Remove import statements (single- or multi-line) — allows docs to show
    // @lumenize/package imports while tests use relative paths. `[\s\S]*?`
    // spans newlines so `import { A,\n B } from '...';` is stripped too.
    .replace(/^import\s+[\s\S]*?from\s+['"].*?['"];?[^\S\n]*$/gm, '')
    // Remove export statements from the beginning (export default, export const, etc.)
    .replace(/^export\s+(default\s+)?(class|function|const|let|var|type|interface|enum)\s+/gm, '$2 ')
    // Remove type parameters from class/interface declarations (e.g., DurableObject<Env> → DurableObject)
    .replace(/(class|interface|type)\s+(\w+)<[^>]+>/g, '$1 $2')
    // Remove generic type parameters from extends/implements (e.g., extends DurableObject<Env> → extends DurableObject)
    .replace(/extends\s+(\w+)<[^>]+>/g, 'extends $1')
    .replace(/implements\s+(\w+)<[^>]+>/g, 'implements $1')
    // Replace wildcard patterns with unique placeholder before removing other comments
    .replace(/\/\/\s*\.\.\.\s*$/gm, '___ELLIPSIS___')
    .replace(/\/\*\s*\.\.\.\s*\*\//g, '___ELLIPSIS___')
    // Remove single-line comments
    .replace(/\/\/.*$/gm, '')
    // Remove multi-line comments
    .replace(/\/\*[\s\S]*?\*\//g, '')
    // Collapse whitespace (including newlines)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalize JSON/JSONC for comparison:
 * Remove comments, support ellipsis wildcards, and collapse whitespace
 * @param {string} code - JSON/JSONC to normalize
 * @returns {string} Normalized JSON
 */
function normalizeJson(code) {
  return code
    // Replace wildcard patterns with unique placeholder before removing other comments
    .replace(/\/\/\s*\.\.\.\s*$/gm, '___ELLIPSIS___')
    .replace(/\/\*\s*\.\.\.\s*\*\//g, '___ELLIPSIS___')
    // Remove single-line comments (JSONC)
    .replace(/\/\/.*$/gm, '')
    // Remove multi-line comments (JSONC)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    // Collapse whitespace (including newlines)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Check if code should use normalization or strict matching
 * @param {string} lang - Language identifier
 * @param {boolean} strict - Strict mode flag
 * @returns {boolean}
 */
function shouldNormalize(lang, strict) {
  if (strict) return false;
  return lang === 'typescript' || lang === 'ts' || lang === 'javascript' || lang === 'js' || lang === 'json' || lang === 'jsonc';
}

/**
 * Languages that are automatically skipped (no verification needed)
 * These are non-code blocks like diagrams, shell commands, etc.
 * An explicit `@check-example` on the fence overrides this, whatever the language.
 */
const AUTO_SKIP_LANGUAGES = new Set([
  'bash',
  'sh',
  'shell',
  'zsh',
  'mermaid',
  'text',
  'txt',
  'plain',
  'diff',
  'markdown',
  'md',
  'yaml',
  'yml',
  'toml',
  'ini',
  'csv',
  'sql',
  'graphql',
  'gql',
  'json',
  'jsonc',
]);

/**
 * Parse annotation to extract test path and options
 * Examples:
 *   @check-example('path/to/test.ts')
 *   @check-example('path/to/test.ts', { strict: true })
 * @param {string} annotation - Annotation string to parse
 * @returns {{ testPath: string; strict: boolean } | null}
 */
function parseAnnotation(annotation) {
  const match = annotation.match(/@check-example\(['"]([^'"]+)['"]\s*(,\s*{[^}]*strict:\s*true[^}]*})?\s*\)/);
  if (!match) return null;
  
  return {
    testPath: match[1],
    strict: !!match[2],
  };
}

/**
 * Infer test path from .mdx file location
 * Examples:
 *   website/docs/utils/route-do-request.mdx → packages/utils/test/route-do-request.test.ts
 *   website/docs/rpc/quick-start.mdx → packages/rpc/test/quick-start.test.ts
 * @param {string} mdxFilePath - Path to .mdx file
 * @returns {string | undefined}
 */
function inferTestPath(mdxFilePath) {
  // Match: docs/<package>/<filename>.mdx
  const match = mdxFilePath.match(/docs\/([^/]+)\/([^/]+)\.mdx$/);
  if (!match) return undefined;
  
  const [, packageName, filename] = match;
  
  // Skip API docs (generated by typedoc)
  if (filename === 'api' || mdxFilePath.includes('/api/')) {
    return undefined;
  }
  
  // Convert kebab-case to kebab-case for test files
  return `packages/${packageName}/test/${filename}.test.ts`;
}

/**
 * Parse @skip-check-approved annotation to extract reason
 * @param {string} line - Line containing the annotation
 * @returns {{ approved: boolean; reason?: string }}
 */
function parseSkipCheckAnnotation(line) {
  // Check for @skip-check-approved(reason)
  const approvedMatch = line.match(/@skip-check-approved\(['"]([^'"]+)['"]\)/);
  if (approvedMatch) {
    return { approved: true, reason: approvedMatch[1] };
  }

  // Check for plain @skip-check-approved (no reason - shouldn't happen but handle it)
  if (line.includes('@skip-check-approved')) {
    return { approved: true, reason: undefined };
  }

  // Plain @skip-check
  if (line.includes('@skip-check')) {
    return { approved: false };
  }

  return { approved: false };
}

/**
 * Extract annotated code blocks from .mdx content
 * @param {string} content - .mdx file content
 * @param {string} filePath - Path to .mdx file
 * @param {boolean} [collectSkips=false] - If true, also collect skip-check info
 * @returns {{ blocks: CodeBlock[], skips: SkipCheckInfo[] }}
 */
function extractCodeBlocks(content, filePath, collectSkips = false) {
  const blocks = [];
  const skips = [];
  const lines = content.split('\n');

  let inCodeBlock = false;
  let currentBlock = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Start of code block
    const codeBlockStart = line.match(/^```(\w+)/);
    if (codeBlockStart && !inCodeBlock) {
      const lang = codeBlockStart[1];

      // Auto-skip non-verifiable languages (bash, mermaid, etc.) unless the fence asks
      // for a check. Skipping an annotated block let a wrangler.jsonc example drift
      // from its source while its @check-example read as verified.
      if (AUTO_SKIP_LANGUAGES.has(lang.toLowerCase()) && !line.includes('@check-example')) {
        // Skip this block entirely - scan ahead to find the closing fence
        for (let j = i + 1; j < lines.length; j++) {
          if (lines[j].startsWith('```')) {
            i = j; // Move index to closing fence
            break;
          }
        }
        continue;
      }

      inCodeBlock = true;
      currentBlock = {
        lang,
        code: [],
        startLine: i + 1,
        fenceLine: line,
      };
      continue;
    }

    // End of code block
    if (line.startsWith('```') && inCodeBlock && currentBlock) {
      inCodeBlock = false;

      // Check fence line for @skip-check or @skip-check-approved
      const fenceHasSkip = currentBlock.fenceLine.includes('@skip-check');
      const firstLineHasSkip = currentBlock.code.length > 0 && currentBlock.code[0].includes('@skip-check');

      if (fenceHasSkip || firstLineHasSkip) {
        const skipLine = fenceHasSkip ? currentBlock.fenceLine : currentBlock.code[0];
        const skipInfo = parseSkipCheckAnnotation(skipLine);

        if (collectSkips) {
          skips.push({
            filePath,
            lineNumber: currentBlock.startLine,
            lang: currentBlock.lang,
            approved: skipInfo.approved,
            reason: skipInfo.reason,
          });
        }

        currentBlock = null;
        continue;
      }
      
      // Determine test path - either explicit or derived from file location
      let testPath;
      let strict = false;
      let annotation = '';
      
      // Check fence line for explicit @check-example
      if (currentBlock.fenceLine.includes('@check-example')) {
        const parsed = parseAnnotation(currentBlock.fenceLine);
        if (parsed) {
          testPath = parsed.testPath;
          strict = parsed.strict;
          annotation = currentBlock.fenceLine;
        }
      }
      // Check first line of code for explicit @check-example (backward compatibility)
      else if (currentBlock.code.length > 0 && currentBlock.code[0].includes('@check-example')) {
        const firstCodeLine = currentBlock.code[0];
        const parsed = parseAnnotation(firstCodeLine);
        if (parsed) {
          testPath = parsed.testPath;
          strict = parsed.strict;
          annotation = firstCodeLine;
          // Remove the annotation line from the code
          currentBlock.code = currentBlock.code.slice(1);
        }
      }
      // Default: infer test path from .mdx file location
      else {
        testPath = inferTestPath(filePath);
        annotation = '(inferred from file path)';
      }
      
      if (testPath) {
        blocks.push({
          code: currentBlock.code.join('\n'),
          lang: currentBlock.lang,
          filePath,
          lineNumber: currentBlock.startLine,
          annotation,
          testPath,
          strict,
        });
      }

      currentBlock = null;
      continue;
    }

    // Inside code block
    if (inCodeBlock && currentBlock) {
      currentBlock.code.push(line);
    }
  }

  return { blocks, skips };
}

/**
 * Verify a code block against its test file
 * @param {CodeBlock} block - Code block to verify
 * @param {Map<string, string>} testFileCache - Cache of test file contents
 * @param {string} repoRoot - Repository root path
 * @returns {VerificationError | null}
 */
function verifyCodeBlock(block, testFileCache, repoRoot) {
  if (!block.testPath) return null;
  
  // Resolve test file path relative to repo root
  const fullTestPath = path.join(repoRoot, block.testPath);
  
  // Read test file (with caching)
  let testContent;
  if (testFileCache.has(fullTestPath)) {
    testContent = testFileCache.get(fullTestPath);
  } else {
    try {
      testContent = fs.readFileSync(fullTestPath, 'utf-8');
      testFileCache.set(fullTestPath, testContent);
    } catch (error) {
      return {
        mdxFile: block.filePath,
        lineNumber: block.lineNumber,
        code: block.code,
        testPath: block.testPath,
        message: `Test file not found: ${fullTestPath}`,
      };
    }
  }
  
  // Normalize or use strict matching
  const useNormalization = shouldNormalize(block.lang, block.strict || false);
  
  // Choose appropriate normalization function based on language
  const isJson = block.lang === 'json' || block.lang === 'jsonc';
  const normalizer = isJson ? normalizeJson : normalizeCode;
  
  const docCode = useNormalization ? normalizer(block.code) : block.code;
  const testCode = useNormalization ? normalizer(testContent) : testContent;
  
  // Check if doc code contains ellipsis wildcards
  if (docCode.includes('___ELLIPSIS___')) {
    // Convert to regex pattern, escaping special chars except our placeholder
    // Trim each part to avoid double-space issues (e.g., "; ___ELLIPSIS___ readonly"
    // would otherwise require two spaces where source has one)
    const pattern = docCode
      .split('___ELLIPSIS___')
      .map(part => part.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*?'); // Non-greedy wildcard
    
    const regex = new RegExp(pattern, 's'); // s flag for dotAll (. matches newlines)
    
    if (!regex.test(testCode)) {
      return {
        mdxFile: block.filePath,
        lineNumber: block.lineNumber,
        code: block.code,
        testPath: block.testPath,
        message: 'Code pattern not found in test file',
      };
    }
  } else {
    // Simple substring match
    if (!testCode.includes(docCode)) {
      return {
        mdxFile: block.filePath,
        lineNumber: block.lineNumber,
        code: block.code,
        testPath: block.testPath,
        message: 'Code not found in test file',
      };
    }
  }
  
  return null;
}

/**
 * Find all .md / .mdx files in a directory
 * @param {string} dir - Directory to search
 * @param {string[]} exclude - Patterns to exclude
 * @returns {string[]}
 */
function findMdxFiles(dir, exclude = []) {
  const files = [];

  function walk(currentDir) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);

      // Skip excluded paths
      if (exclude.some(pattern => fullPath.includes(pattern))) {
        continue;
      }

      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) {
        files.push(fullPath);
      }
    }
  }

  walk(dir);
  return files;
}

/**
 * Check if a page is frozen: its frontmatter carries a `frozen: <date>` line.
 * A frozen page's examples came from tests that no longer run, so there is
 * nothing to check them against; the page says so to its reader.
 * @param {string} content - File content
 * @returns {boolean}
 */
function isFrozen(content) {
  const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
  if (!frontmatterMatch) return false;

  return /^frozen:/m.test(frontmatterMatch[1]);
}

/**
 * Main plugin function
 * @param {import('@docusaurus/types').LoadContext} context - Docusaurus context
 * @param {CheckExamplesOptions} options - Plugin options
 * @returns {import('@docusaurus/types').Plugin}
 */
export default function pluginCheckExamples(context, options = {}) {
  return {
    name: 'docusaurus-plugin-check-examples',

    async postBuild({ outDir }) {
      const startTime = Date.now();
      const repoRoot = context.siteDir.replace(/\/website$/, '');
      const docsDir = path.join(context.siteDir, 'docs');

      // Find all .mdx files
      const mdxFiles = findMdxFiles(docsDir, options.exclude);

      // Report mode: just count skip-check annotations
      if (options.reportMode) {
        console.log('\n📊 Skip-check annotation report\n');

        /** @type {Map<string, { pending: SkipCheckInfo[], approved: SkipCheckInfo[] }>} */
        const byFile = new Map();
        let totalPending = 0;
        let totalApproved = 0;

        for (const mdxFile of mdxFiles) {
          const content = fs.readFileSync(mdxFile, 'utf-8');

          // Skip frozen pages and TypeDoc's generated API pages
          if (isFrozen(content) || mdxFile.includes('/api/')) {
            continue;
          }

          const { skips } = extractCodeBlocks(content, mdxFile, true);

          if (skips.length > 0) {
            const pending = skips.filter((s) => !s.approved);
            const approved = skips.filter((s) => s.approved);
            totalPending += pending.length;
            totalApproved += approved.length;

            const relPath = mdxFile.replace(context.siteDir + '/', '');
            byFile.set(relPath, { pending, approved });
          }
        }

        // Separate files with pending vs approved-only, sort each by count
        const withPending = [...byFile.entries()]
          .filter(([, { pending }]) => pending.length > 0)
          .sort((a, b) => b[1].pending.length - a[1].pending.length);

        const approvedOnly = [...byFile.entries()]
          .filter(([, { pending }]) => pending.length === 0)
          .sort((a, b) => b[1].approved.length - a[1].approved.length);

        for (const [filePath, { pending, approved }] of withPending) {
          const pendingStr = `${pending.length} pending`;
          const approvedStr = approved.length > 0 ? `${approved.length} approved` : '';
          const parts = [pendingStr, approvedStr].filter(Boolean).join(', ');
          console.log(`  ${filePath}: ${parts}`);
        }

        if (withPending.length > 0 && approvedOnly.length > 0) {
          console.log('');
        }

        for (const [filePath, { approved }] of approvedOnly) {
          console.log(`  ${filePath}: ${approved.length} approved`);
        }

        console.log(`\n  Total: ${totalPending} @skip-check (pending), ${totalApproved} @skip-check-approved`);
        console.log(`  Completed in ${Date.now() - startTime}ms\n`);
        return;
      }

      // Normal verification mode
      console.log('\n🔍 Checking code examples...\n');

      const testFileCache = new Map();
      const errors = [];
      let checkedBlocks = 0;
      let skippedFiles = 0;

      for (const mdxFile of mdxFiles) {
        const content = fs.readFileSync(mdxFile, 'utf-8');

        // Skip frozen pages (their examples are no longer tested)
        if (isFrozen(content)) {
          skippedFiles++;
          continue;
        }

        // Skip API documentation (generated by TypeDoc)
        if (mdxFile.includes('/api/')) {
          skippedFiles++;
          continue;
        }

        // Extract code blocks
        const { blocks } = extractCodeBlocks(content, mdxFile);

        // Verify each block
        for (const block of blocks) {
          checkedBlocks++;
          const error = verifyCodeBlock(block, testFileCache, repoRoot);
          if (error) {
            errors.push(error);
          }
        }
      }

      const elapsed = Date.now() - startTime;

      // Report results
      if (errors.length === 0) {
        console.log(`✅ All ${checkedBlocks} code examples verified successfully!`);
        console.log(`   Checked ${mdxFiles.length} files (${skippedFiles} frozen or TypeDoc-generated, ${mdxFiles.length - skippedFiles} checked)`);
        console.log(`   Completed in ${elapsed}ms\n`);
      } else {
        console.error(`\n❌ Found ${errors.length} example verification error(s):\n`);

        for (const error of errors) {
          const relPath = error.mdxFile.replace(context.siteDir, 'website');
          console.error(`📄 ${relPath}:${error.lineNumber}`);
          console.error(`   Test: ${error.testPath}`);
          console.error(`   Error: ${error.message}\n`);
          console.error(`   Expected code:`);
          console.error(`   ${error.code.split('\n').join('\n   ')}\n`);
          console.error(`   Possible issues:`);
          console.error(`   - Function renamed? Check test file for similar patterns`);
          console.error(`   - API changed? Update example to match current implementation`);
          console.error(`   - Test file moved? Update @check-example path\n`);
        }

        console.error(`Completed in ${elapsed}ms\n`);
        throw new Error(`${errors.length} code example(s) failed verification`);
      }
    },
  };
}
