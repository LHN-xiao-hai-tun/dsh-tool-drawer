import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import semver from 'semver'

const root = new URL('../', import.meta.url)
const read = (name) => readFileSync(new URL(name, root), 'utf8')

const pkg = JSON.parse(read('package.json'))
const english = read('README.md')
const chinese = read('README-zh.md')

/** The machine-readable verified build, the single source of truth for the docs tests. */
const verified = pkg.dsh?.verifiedWith

/** Pull the MESSAGES literal out of the client bundle without executing it. */
function clientMessages() {
  const source = read('lib/client.js')
  const marker = 'var MESSAGES = '
  const start = source.indexOf(marker)
  assert.ok(start >= 0, 'client bundle declares MESSAGES')
  const from = start + marker.length
  let depth = 0
  let index = from
  for (; index < source.length; index += 1) {
    const char = source[index]
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) break
    }
  }
  return new Function(`return ${source.slice(from, index + 1)}`)()
}

test('the two READMEs link to each other', () => {
  assert.match(english, /English \| \[中文\]\(README-zh\.md\)/)
  assert.match(chinese, /\[English\]\(README\.md\) \| 中文/)
})

test('each README documents the bridge tools and its own metaphors', () => {
  for (const [label, text, drawer, desk] of [
    ['README.md', english, /drawer/i, /desk/i],
    ['README-zh.md', chinese, /抽屉/, /桌面/],
  ]) {
    for (const name of ['find_tool', 'describe_tool', 'use_tool']) {
      assert.ok(text.includes(name), `${label} mentions ${name}`)
    }
    assert.match(text, drawer, `${label} uses the drawer metaphor`)
    assert.match(text, desk, `${label} uses the desk metaphor`)
  }
})

test('each README lists the version the package verified against', () => {
  const verified = pkg.dsh?.verifiedWith
  assert.ok(typeof verified === 'string' && verified.length > 0, 'package.json declares dsh.verifiedWith')
  for (const [label, text] of [['README.md', english], ['README-zh.md', chinese]]) {
    assert.ok(text.includes(verified), `${label} mentions ${verified}`)
  }
})

test('the client dictionaries cover exactly the same keys', () => {
  const messages = clientMessages()
  assert.deepEqual(Object.keys(messages).sort(), ['en', 'zh'])
  const englishKeys = Object.keys(messages.en).sort()
  assert.deepEqual(Object.keys(messages.zh).sort(), englishKeys)
  for (const language of Object.keys(messages)) {
    for (const [key, value] of Object.entries(messages[language])) {
      assert.equal(typeof value, 'string', `${language}.${key} is a string`)
      assert.ok(value.trim().length > 0, `${language}.${key} is not empty`)
    }
  }
})

test('the client registers exactly the dictionaries it ships', () => {
  const source = read('lib/client.js')
  assert.match(source, /locale\.register\(NS, id, MESSAGES\[id\]\)/)
  assert.match(source, /for \(var id of \['en', 'zh'\]\)/)
})

test('package exports and bundle entry point at files that exist', () => {
  assert.equal(pkg.main, 'lib/index.js')
  read('lib/index.js')
  read(pkg.exports['./client'])
  read(pkg.dsh.bundle.patch)
})

test('every shipped documentation file exists', () => {
  for (const entry of pkg.files) {
    if (entry === 'lib' || entry === 'locale') continue
    read(entry)
  }
  assert.ok(pkg.files.includes('README.md'))
  assert.ok(pkg.files.includes('README-zh.md'))
})

// The peer convention, shared with dsh-compaction-policy: every `@deepseek-ai/dsh-*`
// peer carries one arm per verified DSH line — `>=` the line's first verified
// release — each capped at the next line's start (`<x.y.z-0`) except the newest
// line, which stays open so a future DSH release that doesn't touch the seams still
// loads. All dsh peers carry the identical string.
test('every harness peer is one arm per verified line, capped but for the newest, and admits the verified build', () => {
  const peers = Object.entries(pkg.peerDependencies ?? {}).filter(([name]) =>
    /^@deepseek-ai\/dsh(-|$)/.test(name),
  )
  assert.ok(peers.length > 0, 'the plugin consumes harness services, so it declares harness peers')
  const ranges = new Set(peers.map(([, range]) => range))
  assert.equal(ranges.size, 1, 'the harness peers must move together')
  for (const [name, range] of peers) {
    const arms = range.split('||').map((part) => part.trim())
    arms.forEach((arm, index) => {
      assert.match(arm, /^>=[\d.]+(?:-[\w.]+)?(?: <[\d.]+-0)?$/, `${name} arm "${arm}" must be ">=first-verified" or ">=first-verified <next-line-0"`)
      if (index < arms.length - 1) {
        assert.ok(arm.includes(' <'), `${name} arm "${arm}" must be capped at the next line's start; only the newest line stays open`)
      }
    })
    assert.ok(
      semver.satisfies(verified, range, { includePrerelease: true }),
      `${name} (${range}) must admit the verified build ${verified}`,
    )
    // The loader's check passes includePrerelease, but npm and pnpm use the default
    // semantics, where a prerelease only matches a comparator on its own tuple. One
    // union arm per verified line is what keeps installs warning-free.
    assert.ok(
      semver.satisfies(verified, range),
      `${name} (${range}) must also admit ${verified} under npm's default semver`,
    )
  }
})

test('the browser-half peers and imports stay declared', () => {
  const peers = pkg.peerDependencies ?? {}
  for (const name of [
    'react',
    '@deepseek-ai/schemastery',
    '@deepseek-ai/dsh-client-ui-settings',
    '@deepseek-ai/dsh-client-ui-primitives',
  ]) {
    assert.ok(peers[name], `${name} must stay a declared peer`)
  }
})
