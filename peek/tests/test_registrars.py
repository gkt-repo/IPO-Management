import pytest

from app.models import AllotmentStatus
from app.registrars.kfintech import KFintechAdapter
from app.registrars.linkintime import LinkIntimeAdapter, parse_dataset


def test_kfin_allotted():
    result = KFintechAdapter._parse({"data": [{"All_Shares": "20", "App_Shares": "100", "Name": "Test"}]})
    assert result.status is AllotmentStatus.ALLOTTED
    assert result.shares_allotted == 20


def test_kfin_not_allotted():
    result = KFintechAdapter._parse({"data": [{"All_Shares": "0", "App_Shares": "100", "Name": "Test"}]})
    assert result.status is AllotmentStatus.NOT_ALLOTTED


def test_kfin_empty_is_not_applied():
    result = KFintechAdapter._parse({"data": []})
    assert result.status is AllotmentStatus.NOT_APPLIED


def test_kfin_unknown_schema_is_failure():
    result = KFintechAdapter._parse({"data": [{"Name": "Test"}]})
    assert result.status is AllotmentStatus.LOOKUP_FAILED


def test_mufg_dataset_parser():
    xml = "<NewDataSet><Table><company_id>123</company_id><companyname>Example IPO</companyname></Table></NewDataSet>"
    assert parse_dataset(xml) == [{"company_id": "123", "companyname": "Example IPO"}]


def test_mufg_empty_dataset_is_not_applied():
    adapter = LinkIntimeAdapter()
    result = adapter._parse_result([])
    assert result.status is AllotmentStatus.NOT_APPLIED


def test_mufg_share_parser_not_allotted():
    # Exercise the actual response parser through a tiny subclass helper added below.
    adapter = LinkIntimeAdapter()
    result = adapter._parse_result([{"Name": "Test", "Alloted_Shares": "0"}])
    assert result.status is AllotmentStatus.NOT_ALLOTTED


@pytest.mark.parametrize('value', [None, '', 'pending', '-1', '5oops'])
def test_kfin_incomplete_share_count_is_failure(value):
    result = KFintechAdapter._parse({'data': [{'App_Shares': '50', 'All_Shares': value}]})
    assert result.status is AllotmentStatus.LOOKUP_FAILED


@pytest.mark.parametrize('payload', ['', 'Maintenance', '<html>Error</html>', '<NewDataSet><Error>Unavailable</Error></NewDataSet>'])
def test_mufg_unrecognized_payload_is_failure(payload):
    with pytest.raises(ValueError):
        parse_dataset(payload)


@pytest.mark.parametrize('value', ['', 'pending', '-1', '5oops'])
def test_mufg_invalid_share_count_is_failure(value):
    result = LinkIntimeAdapter._parse_result([{'ALLOT': value}])
    assert result.status is AllotmentStatus.LOOKUP_FAILED


def test_kfin_404_record_not_found_is_not_applied(monkeypatch):
    import asyncio
    import httpx
    from app.registrars.base import IPORef

    class _FakeResponse:
        status_code = 404
        text = '{"message":"record not found"}'

        def raise_for_status(self):
            raise httpx.HTTPStatusError("404", request=httpx.Request("GET", "https://example.com"), response=self)

        def json(self):
            return {"message": "Record not found"}

    class _FakeClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, *args, **kwargs):
            return _FakeResponse()

    monkeypatch.setattr("app.registrars.kfintech.make_client", lambda *a, **kw: _FakeClient())
    result = asyncio.run(KFintechAdapter().check("ABCDE1234F", IPORef("kfintech", "123", "Test IPO")))
    assert result.status is AllotmentStatus.NOT_APPLIED
