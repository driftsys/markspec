# Codebeamer export — design

Status: draft, not approved. No tracking issue exists yet.

## Goal

Export a MarkSpec document to a form that Codebeamer can import: a tree of
tracker items, where each item has an attribute set and a description in
Codebeamer wiki markup.

The first version writes files only. It makes no network call and contains no
Codebeamer API client.

## Background

Codebeamer wiki markup is a variant of the JSPWiki syntax. It is not Markdown,
and the Codebeamer editor does not parse Markdown. A requirement in Codebeamer
is a tracker item. Wiki markup is the format of the item's Description field.

MarkSpec has no Codebeamer connector today.
`docs/spec/internal/markspec-external-sync-model.md` describes a generic sync
model and leaves per-tool connectors out of its scope.

## The export tree

One Markdown file gives one tree. Each node is one Codebeamer item. Each node
has the same three parts.

```text
node
  item        kind, summary, position among its siblings
  attributes  key → value or values; empty for prose nodes
  body        Markdown AST of the node's own text
  children    ordered list of nodes
```

The body stays a Markdown AST in the tree. The wiki markup is generated from it
in the last step of the export. The tree itself contains nothing specific to
Codebeamer.

### Node kinds

| Kind          | MarkSpec source                 | Summary                | Attributes                                  | Body                                           |
| ------------- | ------------------------------- | ---------------------- | ------------------------------------------- | ---------------------------------------------- |
| `document`    | the file and its front matter   | document title         | front-matter fields                         | prose before the first heading                 |
| `heading`     | `## Braking`                    | heading text           | none                                        | prose below the heading, up to the next node   |
| `entry`       | `- [SRS_BRK_0001] Title`        | `[SRS_BRK_0001] Title` | display ID, ULID, type, labels, trace links | entry body, without the title line and trailer |
| `information` | prose between two sibling nodes | empty                  | none                                        | that prose                                     |

### Example

```text
document                                    (root, from front matter)
├─ attributes   title, document-id
├─ body         prose before the first heading
└─ children
   ├─ heading "Braking"
   │  ├─ body         prose under the heading
   │  └─ children
   │     ├─ entry "[SRS_BRK_0001] Sensor debouncing"
   │     │  ├─ attributes   Display-id, Id, Type, Labels, Satisfies
   │     │  └─ body         entry body
   │     ├─ information
   │     │  └─ body         prose between the two entries
   │     └─ entry "[SRS_BRK_0002] Fault latching"
   │        ├─ attributes   Display-id, Id, Type, Labels
   │        └─ body         entry body
   └─ heading "Diagnostics"
      └─ children ...
```

### Rules that build the tree

1. A heading becomes a `heading` node. Its parent is the nearest heading above
   it with a lower level, or the `document` node when there is none.
2. An entry becomes an `entry` node. Its parent is the heading that the entry is
   located under, or the `document` node when there is none.
3. An `entry` node has no children. MarkSpec entries are flat list items.
4. The children of a node keep the order of the document.
5. Prose directly below a heading, before the first child node, is the body of
   that `heading` node.
6. Prose located after a child node and before the next sibling or the next
   heading becomes an `information` node at that position.
7. A heading that skips levels (`##` followed by `####`) attaches to the nearest
   heading above it with a lower level. No empty node is created for the skipped
   level.

### Entry node content

- **Summary:** the display ID in brackets, a space, then the title. The list
  marker `-` is not part of the summary.
- **Attributes:** the display ID, the `Id` ULID, the resolved type, the labels,
  and every trailer attribute. A trace attribute keeps its list of target
  display IDs. Any scenario locator on a target is kept with it.
- **Body:** the entry body only. Trailer attributes are never written into the
  wiki text.

The `Id` ULID is the stable key that matches an exported item to an existing
Codebeamer item on a later export. A display ID can be renamed; a ULID cannot.

### Sources other than one Markdown file

- A source file (doc comments) gives `entry` nodes only, as children of one
  `document` node. It has no `heading` or `information` nodes.
- A `.feature` file is out of scope for the first version.
- A book (`SUMMARY.md`) is out of scope for the first version. A later version
  can add one level above the `document` nodes.

## Wiki markup generation

A serializer walks the Markdown AST of a node body and returns Codebeamer wiki
markup. It is a pure function in `core/`, with one fixture test per construct.

- Text nodes pass through one escaping function. Code nodes do not.
- A construct with no Codebeamer equivalent gets a defined fallback and one
  diagnostic. Nothing is removed without a diagnostic.
- `{{name}}` Mustache variables are resolved before serialization, because
  `{{text}}` is monospace in Codebeamer wiki markup.
- A reference to another entry in body text is written as escaped literal text.
  A link of the form `[ISSUE:<n>]` needs the Codebeamer item number, which is
  known only after an import.
- Images are reported as unsupported in the first version.

| Markdown             | Codebeamer wiki markup                             |
| -------------------- | -------------------------------------------------- |
| `#` to `#####`       | `!1` to `!5`; a level 6 heading is written as `!5` |
| `**bold**`           | `__bold__`                                         |
| `*italic*`           | `''italic''`                                       |
| `~~strike~~`         | `%%strike strike %%`                               |
| `` `code` ``         | `{{code}}`                                         |
| fenced code block    | `{{{` … `}}}`; the language is not kept            |
| `[text](http://url)` | `[text\|http://url]`                               |
| `-` list, nested     | `*`, `**`                                          |
| `1.` list, nested    | `#`, `##`                                          |
| `> quote`            | `> quote`                                          |
| `---`                | `----`                                             |
| hard line break      | `\\`                                               |
| table header row     | `\|\| a \|\| b`                                    |
| table body row       | `\| a \| b`                                        |

Constructs with a fallback and a diagnostic: task list items, inline HTML, HTML
comments, a list item with more than one paragraph, a code block inside a list
item.

## Output of the first version

`markspec export cbwiki <paths...>` writes one JSON document to stdout: the
export tree, with each node body already serialized to wiki markup. Diagnostics
go to stderr. The output is deterministic.

The mapping of an attribute key to a Codebeamer field (text, choice, reference)
depends on the configuration of each tracker. It is not part of the tree and not
part of the first version.

## Out of scope for the first version

- Sending items to Codebeamer over REST.
- Reading items back from Codebeamer.
- Uploading images as attachments.
- Mapping attribute keys to Codebeamer field IDs.

## Alternatives considered

- **Markdown → HTML → wiki markup.** Codebeamer has no supported HTML-to-wiki
  API. The internal conversion endpoint is not supported by the vendor.
  Rejected.
- **Embedding HTML in the Description through the wiki HTML plugin.** The
  description would not be editable as wiki text in Codebeamer, and the plugin
  may be disabled on an instance. Rejected for the default path.
- **One `information` item per paragraph.** It gives many small items and does
  not match how a Codebeamer document is read. Rejected in favour of one body
  per heading.
- **Appending prose between two entries to the previous entry's description.**
  It mixes non-normative text into a requirement. Rejected in favour of an
  `information` node.
- **Storing wiki markup in the tree instead of the Markdown AST.** It makes the
  tree specific to Codebeamer. Rejected, so the same tree can serve another
  export format later.

## Open questions

1. The exact escaping rules of Codebeamer wiki markup. The vendor documentation
   does not state whether `~` escapes every trigger. A set of fixtures rendered
   once through the `wiki2html` REST endpoint of a real instance answers this.
2. Whether inline code is better written as `{{code}}` or as `{{{code}}}`.
3. Whether table column alignment is kept through per-cell styles or dropped.
4. Whether a list that mixes ordered and unordered levels renders correctly.
5. How Codebeamer represents a heading and a prose item in a requirement tracker
   (Folder and Information item types), and how the parent and child order is
   set on import. This description comes from memory and is not verified.
6. Whether an `information` node needs a non-empty summary in Codebeamer.

## Trace links

No STK or SAD entry covers export to an external ALM tool format today. One or
more STK entries are needed before implementation. Related records: ADR-006
(property model, external systems), ADR-007 (document structure), and
`docs/spec/internal/markspec-external-sync-model.md`.
