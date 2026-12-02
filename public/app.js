let tab = 'board';
$('#board-tab').onclick = () => { tab = 'board'; render(); };
$('#runs-tab').onclick = () => { tab = 'runs'; render(); };
function render() {
  $('#board-tab').setAttribute('aria-pressed',tab === 'board');
  $('#runs-tab').setAttribute('aria-pressed',tab === 'runs');
  $('#qa').innerHTML = tab === 'board' ? board() : testRuns();
}
function board() {
  return '<div class="controls">' + editButton('defects',null,'Report defect') + '</div><div class="board">' +
    config.tables.defects.fields.Status.map(status => {
      const cards = rows('defects').filter(row => row.data.Status === status);
      return '<section class="lane"><h2>' + escape(status) + ' · ' + cards.length + '</h2>' +
        cards.map(row => '<article class="defect"><small>' + escape(row.data.Severity) + ' · #' + row.id + '</small><h3>' +
          escape(row.data.Defect) + '</h3><details><summary>Reproduction</summary><p>' + escape(row.data.Steps) +
          '</p><p>Expected: ' + escape(row.data.Expected) + '</p><p>Actual: ' + escape(row.data.Actual) +
          '</p></details>' + editButton('defects',row,'Update defect') + '</article>').join('') + '</section>';
    }).join('') + '</div>';
}
function testRuns() {
  const cases = rows('cases');
  const passed = cases.filter(row => row.data.Result === 'Pass').length;
  const executed = cases.filter(row => ['Pass','Fail'].includes(row.data.Result)).length;
  return '<section class="panel"><h2>Test execution</h2><p>' + passed + ' passed of ' + executed +
    ' completed cases · ' + cases.filter(row => row.data.Result === 'Blocked').length + ' blocked</p>' +
    editButton('cases',null,'New test case') + cases.map(row =>
      '<article class="run"><small>' + escape(row.data.Area + ' · ' + row.data.Result) + '</small><h3>' +
      escape(row.data['Test case']) + '</h3><p>' + escape(row.data.Steps) + '</p><p>Expected: ' +
      escape(row.data.Expected) + '</p>' + editButton('cases',row,'Edit test case') + actionButton('execute','Record execution',row) +
      '<details><summary>Execution history</summary>' + [...(row.data.Executions || [])].reverse().map(entry =>
        '<p>'+escape(entry.result+' · '+entry.author+' · '+displayTime(entry.time))+'<br>'+escape(entry.evidence)+'</p>'
      ).join('') + '</details></article>').join('') + '</section>';
}
