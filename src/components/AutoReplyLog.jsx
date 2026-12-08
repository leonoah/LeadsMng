const fmt = new Intl.DateTimeFormat('he-IL', { dateStyle: 'short', timeStyle: 'short' });

export default function AutoReplyLog({ rows }) {
  if (!rows.length) return <div className="empty">עדיין לא נשלחו תשובות אוטומטיות.</div>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>תאריך</th>
            <th>אל</th>
            <th>ההודעה שהתקבלה</th>
            <th>התשובה</th>
            <th>סטטוס</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.chatId}-${r.at}`}>
              <td className="nowrap">{fmt.format(new Date(r.at * 1000))}</td>
              <td>
                <div>{r.chatName}</div>
                <small className="muted ltr">{r.senderNumber}</small>
              </td>
              <td className="body">{r.incoming}</td>
              <td className="body">{r.reply}</td>
              <td>{r.ok ? '✅ נשלח' : <span className="error-text">❌ {r.error}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
