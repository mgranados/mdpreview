# Images

A block-level local image (renders as pixels in kitty/Ghostty/iTerm2/WezTerm):

![test gradient](../fixtures/gradient.png)

A missing file degrades to a label:

![missing image](nope.png)

An inline image mixed with text — ![icon](../fixtures/gradient.png) — stays a
placeholder, since a cell-height pixel image would be unreadable.

A remote image (fetched with a 3s timeout when a pixel protocol is active):

![remote badge](https://example.com/badge.png)
