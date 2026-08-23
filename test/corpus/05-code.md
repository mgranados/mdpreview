A fenced block:

```ts
const x: number = 42;
function greet(name: string) {
  return `hello ${name}`;
}
```

No language:

```
plain preformatted
  indentation preserved
        even deep
```

Markdown inside a fence must survive verbatim:

```markdown
# Not a real heading
**not bold** and | not | a | table |
- not a list
[not a link](nope)
```

Tildes work too:

~~~python
print("hi")
~~~

A fence with a very long line that would exceed any reasonable terminal width and therefore exercises the truncate-with-marker path of the code renderer beyond one hundred and twenty columns easily.

```js
const url = "https://example.com/some/extremely/long/path/segment/that/keeps/going/and/going/and/going/forever/basically";
```
