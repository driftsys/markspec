# Configuration

Set project defaults in `.markspec.yaml` and file defaults in Markdown front
matter. See the [CLI reference](cli.md#markspecyaml) for other project settings
and [Profiles](profiles.md) for profile activation.

## Allocate every entry of a repository to one component

Use this recipe when a repository describes one software component.

1. Define the component as an entry, for example `SWC_BRAKE_CTRL`. Use a profile
   whose applicable entry types allow `Allocated-to` to that component type.
2. Add the component's display ID to the project's `.markspec.yaml`.

   ```yaml
   default-attributes:
     Allocated-to: SWC_BRAKE_CTRL
   ```

3. Run `markspec check` from the project root. To inspect an allocation and its
   source, pass the entry's display ID and the files that define the entry and
   the component.

   ```sh
   markspec show REQ_BRAKE_0001 docs/requirements.md docs/components.md
   ```

Each eligible authored entry without an `Allocated-to:` trailer inherits the
allocation. An entry with its own allocation keeps that allocation. The
component never inherits a link to itself. For a requirement with no explicit
discipline, freeze, or discipline-bearing type, an allocation to a software
component yields `software`.

Compiled JSON, JSON and YAML exports, `markspec show`, editor inlay hints and
hover, and [the traceability report](cli.md#report) show the inherited
allocation and its source.

## Front-matter defaults

Put a default in the YAML front matter at the top of a Markdown file when it
applies to that file. For example, use the following in a project whose label
vocabulary includes `ASIL-B`.

```yaml
---
labels: [ASIL-B]
default-attributes:
  Discipline: software
---
```

`labels:` labels the document and adds the label to every authored entry in the
file. Use either `labels:` or `default-attributes.Labels` in one block.
Inherited labels combine with entry labels. For a single-value attribute, the
file default takes precedence over a project or profile default, and an entry
trailer takes precedence over the file default.

A default discipline supplies the last fallback after the authored override,
freeze, type and allocation channels. An entry allocated to a hardware component
can therefore keep its `hardware` discipline in this file. `markspec fmt` leaves
inherited values out of the trailers.

See [Default attributes](../spec/language/language.md#26-default-attributes) for
applicability and validation.
