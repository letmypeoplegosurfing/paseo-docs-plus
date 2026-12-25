# 병합된 표

앞 문단

<table>
  <caption>분기별 <b>실적</b></caption>
  <colgroup><col width="30%"><col><col></colgroup>
  <thead>
    <tr><th rowspan="2">항목</th><th colspan="2">2026년</th></tr>
    <tr><th align="right">상반기</th><th align="right">하반기</th></tr>
  </thead>
  <tbody>
    <tr><td>매출</td><td align="right">1,200</td><td align="right"><b>1,350</b></td></tr>
    <tr><td rowspan="2">비용 &amp; 이익</td><td align="right">900&nbsp;</td><td>—</td></tr>
    <tr><td colspan="2">합계는 <code>a|b</code>, <a href="https://example.com/a?b=1&amp;c=2">링크</a><br>두 번째 줄</td></tr>
  </tbody>
  <tfoot>
    <tr><td colspan="3"><em>주의</em>: 단위는 백만 원</td></tr>
  </tfoot>
</table>

표 다음 문단

<table>
<tr>
<td>

- 목록
  - 안쪽

두 번째 **문단**

</td>
<td>

```js
const a = 1;

const b = 2;
```

</td>
</tr>
<tr>
<td colspan="2">

$x^2$ 와 [참조][ref], ~~취소~~

</td>
</tr>
</table>

- 항목 안의 표

  <table>
  <tr><th>가</th><td>나</td></tr>
  <tr><th>다</th><td><ul><li>하나</li><li>둘<ol start="3"><li>셋</li></ol></li></ul></td></tr>
  </table>

> <table>
> <tr><th>인용</th><th>안</th></tr>
> <tr><td><p>첫째</p><p>둘째</p></td><td><img src="a.png" alt="그림" width="40"></td></tr>
> </table>

<TABLE border=1 align="center">
<TR><TH>A</TH><TH>B</TH></TR>
<TR><TD VALIGN=top>1</TD><TD style="text-align: center">2</TD></TR>
<TR><TD>짧은 줄</TD></TR>
</TABLE>

<table><tr><td><pre lang="py">
def f():
    return 1
</pre></td><td><div align="center">상자</div></td><td><kbd>A</kbd> <u>b</u></td></tr></table>

<table>
<tr><th>평범한</th><th>표</th></tr>
<tr><td>1</td><td>2</td></tr>
</table>

[ref]: https://example.com
