export const actions = {
  execute({input, name, db, fail}) {
    if (!Number.isSafeInteger(input.id) || input.id <= 0) fail('Invalid record ID');
    const {Result,Evidence} = input.data || {};
    if (!['Pass','Fail','Blocked'].includes(Result) || typeof Evidence !== 'string' || !Evidence.trim() || Evidence.length > 2000) {
      fail('Choose a result and enter evidence of up to 2,000 characters');
    }
    const event = {result:Result, evidence:Evidence.trim(), author:name, time:new Date().toISOString()};
    const row = db.prepare("SELECT data FROM records WHERE id=? AND owner=? AND kind='cases' AND sample=0").get(input.id,name);
    if (!row) fail('Workspace record unavailable',404);
    const data = JSON.parse(row.data);
    const history = data.Executions || [];
    if (history.length >= 100) fail('This record has reached its history limit',409);
    data.Executions = [...history,event];
    data.Result = Result;
    db.prepare('UPDATE records SET data=? WHERE id=?').run(JSON.stringify(data),input.id);
    return {message:'Execution recorded'};
  }
};
