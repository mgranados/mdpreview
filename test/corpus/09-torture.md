# Mixed torture file

> A quote containing a list:
> 1. first
> 2. second with **bold**
>
> and a fence:
> ```
> quoted code
> ```

- A list item containing a quote:
  > inner quote line
- And one containing a fence:
  ```js
  const inList = true;
  ```
- And one containing a table:
  | a | b |
  |---|---|
  | 1 | 2 |

## Unclosed things must not crash

An *unclosed emphasis, a **dangling strong, a `dangling backtick, and a [dangling bracket.

An unclosed fence at the end of a section:

## After the chaos

| header only table | second |
|---|---|

Empty list items:

-
- content
-

####### Seven hashes is not a heading.

***bold em at line start*** and text after.
